use std::future::{Future, IntoFuture};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::tasks::TaskManager;

#[derive(Clone, Debug)]
pub struct Readiness(Arc<AtomicBool>);

impl Readiness {
    pub fn new(ready: bool) -> Self {
        Self(Arc::new(AtomicBool::new(ready)))
    }

    pub fn is_ready(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }

    pub fn set(&self, ready: bool) {
        self.0.store(ready, Ordering::Release);
    }
}

pub async fn signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};

        match signal(SignalKind::terminate()) {
            Ok(mut terminate) => {
                tokio::select! {
                    _ = terminate.recv() => {}
                    _ = tokio::signal::ctrl_c() => {}
                }
            }
            Err(error) => {
                tracing::warn!(
                    %error,
                    "failed to register SIGTERM handler; falling back to Ctrl-C only"
                );
                let _ = tokio::signal::ctrl_c().await;
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
    tracing::info!("shutdown signal received");
}

pub async fn serve<F>(
    listener: TcpListener,
    router: Router,
    readiness: Readiness,
    tasks: TaskManager,
    drain_timeout: Duration,
    shutdown: F,
) -> std::io::Result<()>
where
    F: Future<Output = ()> + Send + 'static,
{
    let local_addr = listener.local_addr()?;
    tracing::info!(addr = %local_addr, "listening");

    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let server = axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            let _ = stop_rx.await;
        })
        .into_future();
    tokio::pin!(server);
    tokio::pin!(shutdown);

    tokio::select! {
        result = &mut server => return result,
        _ = &mut shutdown => {}
    }

    readiness.set(false);
    tracing::info!(
        drain_timeout_ms = drain_timeout.as_millis() as u64,
        "draining in-flight requests and tasks"
    );
    let _ = stop_tx.send(());

    let drain = async {
        let (server_result, report) = tokio::join!(&mut server, tasks.shutdown(drain_timeout));
        tracing::info!(
            completed_tasks = report.completed,
            aborted_tasks = report.aborted,
            timed_out = report.timed_out,
            "background tasks stopped"
        );
        server_result
    };

    match tokio::time::timeout(drain_timeout, drain).await {
        Ok(result) => result,
        Err(_) => {
            tracing::warn!(
                drain_timeout_ms = drain_timeout.as_millis() as u64,
                "drain timeout exceeded; forcing shutdown"
            );
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use std::net::SocketAddr;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use axum::routing::get;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;
    use tokio::sync::oneshot;

    use super::*;
    use crate::tasks::TaskConfig;

    async fn send_get(addr: SocketAddr, path: &str) -> String {
        let mut stream = TcpStream::connect(addr).await.expect("connect");
        let request = format!("GET {path} HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n");
        stream
            .write_all(request.as_bytes())
            .await
            .expect("write request");
        let mut buffer = Vec::new();
        let _ = stream.read_to_end(&mut buffer).await;
        String::from_utf8_lossy(&buffer).into_owned()
    }

    #[tokio::test]
    async fn drain_waits_for_inflight_request_and_rejects_new_connections() {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("local addr");
        let (started_tx, started_rx) = oneshot::channel::<()>();
        let started_tx = Arc::new(Mutex::new(Some(started_tx)));
        let (release_tx, release_rx) = oneshot::channel::<()>();
        let release_rx = Arc::new(Mutex::new(Some(release_rx)));

        let router = Router::new().route(
            "/slow",
            get(move || {
                let started_tx = Arc::clone(&started_tx);
                let release_rx = Arc::clone(&release_rx);
                async move {
                    let sender = { started_tx.lock().expect("lock").take() };
                    if let Some(sender) = sender {
                        let _ = sender.send(());
                    }
                    let receiver = { release_rx.lock().expect("lock").take() };
                    if let Some(receiver) = receiver {
                        let _ = receiver.await;
                    }
                    "done"
                }
            }),
        );

        let readiness = Readiness::new(true);
        let tasks =
            TaskManager::new(TaskConfig::new(2, Duration::from_secs(1))).expect("task manager");
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        let server = tokio::spawn(serve(
            listener,
            router,
            readiness.clone(),
            tasks,
            Duration::from_secs(2),
            async move {
                let _ = shutdown_rx.await;
            },
        ));

        let client = tokio::spawn(send_get(addr, "/slow"));
        started_rx.await.expect("slow handler started");
        shutdown_tx.send(()).expect("trigger shutdown");

        let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
        while readiness.is_ready() {
            assert!(
                tokio::time::Instant::now() < deadline,
                "readiness was not cleared on shutdown"
            );
            tokio::time::sleep(Duration::from_millis(5)).await;
        }

        let mut refused = false;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
        while tokio::time::Instant::now() < deadline {
            match TcpStream::connect(addr).await {
                Err(_) => {
                    refused = true;
                    break;
                }
                Ok(_) => tokio::time::sleep(Duration::from_millis(10)).await,
            }
        }
        assert!(refused, "listener kept accepting after shutdown signal");

        release_tx.send(()).expect("release slow handler");
        let response = client.await.expect("client task");
        assert!(
            response.starts_with("HTTP/1.1 200"),
            "in-flight request should finish: {response}"
        );
        let result = server.await.expect("server task");
        assert!(result.is_ok());
        assert!(!readiness.is_ready());
    }

    #[tokio::test]
    async fn drain_timeout_forces_shutdown_of_hanging_request() {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("local addr");
        let (started_tx, started_rx) = oneshot::channel::<()>();
        let started_tx = Arc::new(Mutex::new(Some(started_tx)));

        let router = Router::new().route(
            "/hang",
            get(move || {
                let started_tx = Arc::clone(&started_tx);
                async move {
                    let sender = { started_tx.lock().expect("lock").take() };
                    if let Some(sender) = sender {
                        let _ = sender.send(());
                    }
                    std::future::pending::<()>().await;
                    "never"
                }
            }),
        );

        let readiness = Readiness::new(true);
        let tasks =
            TaskManager::new(TaskConfig::new(1, Duration::from_secs(1))).expect("task manager");
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        let server = tokio::spawn(serve(
            listener,
            router,
            readiness,
            tasks,
            Duration::from_millis(150),
            async move {
                let _ = shutdown_rx.await;
            },
        ));

        let client = tokio::spawn(send_get(addr, "/hang"));
        started_rx.await.expect("hanging handler started");
        let started_at = tokio::time::Instant::now();
        shutdown_tx.send(()).expect("trigger shutdown");
        let result = tokio::time::timeout(Duration::from_secs(1), server)
            .await
            .expect("serve must return once drain timeout elapses")
            .expect("server task");
        let elapsed = started_at.elapsed();
        assert!(result.is_ok());
        assert!(
            elapsed >= Duration::from_millis(120),
            "elapsed: {elapsed:?}"
        );
        assert!(elapsed < Duration::from_secs(1), "elapsed: {elapsed:?}");
        // 真实进程在 serve 返回后立即退出，挂起连接随进程终止；此处取消测试客户端即可。
        client.abort();
    }
}
