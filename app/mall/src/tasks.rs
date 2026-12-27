// I0-01 只提供进程内任务骨架（并发上限、租约占位、优雅停止），暂不注册业务任务；
// 租约与派发 API 由单元测试覆盖，待 I0-02 起由真实任务接入。
#![allow(dead_code)]

use std::collections::HashMap;
use std::fmt;
use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use tokio::sync::{Mutex as AsyncMutex, Semaphore};
use tokio::task::JoinSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TaskConfig {
    pub concurrency_limit: usize,
    pub lease_ttl: Duration,
}

impl TaskConfig {
    pub fn new(concurrency_limit: usize, lease_ttl: Duration) -> Self {
        Self {
            concurrency_limit,
            lease_ttl,
        }
    }
}

impl Default for TaskConfig {
    fn default() -> Self {
        Self {
            concurrency_limit: 4,
            lease_ttl: Duration::from_secs(60),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TaskError {
    Stopped,
    LeaseHeld { key: String },
    InvalidConfig(&'static str),
}

impl fmt::Display for TaskError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Stopped => formatter.write_str("task manager is stopped"),
            Self::LeaseHeld { key } => write!(formatter, "lease already held for key {key}"),
            Self::InvalidConfig(reason) => {
                write!(formatter, "invalid task configuration: {reason}")
            }
        }
    }
}

impl std::error::Error for TaskError {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShutdownReport {
    pub completed: usize,
    pub aborted: usize,
    pub timed_out: bool,
}

struct Lease {
    owner: uuid::Uuid,
    expires_at: std::time::Instant,
}

pub struct LeaseGuard {
    inner: Weak<TaskManagerInner>,
    key: String,
    owner: uuid::Uuid,
}

impl LeaseGuard {
    pub fn key(&self) -> &str {
        &self.key
    }
}

impl Drop for LeaseGuard {
    fn drop(&mut self) {
        if let Some(inner) = self.inner.upgrade() {
            if let Ok(mut leases) = inner.leases.lock() {
                let owned_by_self = leases
                    .get(&self.key)
                    .is_some_and(|lease| lease.owner == self.owner);
                if owned_by_self {
                    leases.remove(&self.key);
                }
            }
        }
    }
}

struct TaskManagerInner {
    config: TaskConfig,
    semaphore: Arc<Semaphore>,
    leases: Mutex<HashMap<String, Lease>>,
    accepting: AtomicBool,
    tasks: AsyncMutex<JoinSet<()>>,
}

#[derive(Clone)]
pub struct TaskManager {
    inner: Arc<TaskManagerInner>,
}

impl TaskManager {
    pub fn new(config: TaskConfig) -> Result<Self, TaskError> {
        if config.concurrency_limit == 0 {
            return Err(TaskError::InvalidConfig(
                "concurrency_limit must be at least 1",
            ));
        }
        if config.lease_ttl.is_zero() {
            return Err(TaskError::InvalidConfig(
                "lease_ttl must be greater than zero",
            ));
        }
        Ok(Self {
            inner: Arc::new(TaskManagerInner {
                config,
                semaphore: Arc::new(Semaphore::new(config.concurrency_limit)),
                leases: Mutex::new(HashMap::new()),
                accepting: AtomicBool::new(true),
                tasks: AsyncMutex::new(JoinSet::new()),
            }),
        })
    }

    pub fn is_accepting(&self) -> bool {
        self.inner.accepting.load(Ordering::Acquire)
    }

    pub fn claim_lease(&self, key: &str, now: std::time::Instant) -> Result<LeaseGuard, TaskError> {
        let expires_at = now
            .checked_add(self.inner.config.lease_ttl)
            .ok_or(TaskError::InvalidConfig("lease_ttl overflows clock"))?;
        let mut leases = self.inner.leases.lock().map_err(|_| TaskError::Stopped)?;
        if let Some(existing) = leases.get(key) {
            if existing.expires_at > now {
                return Err(TaskError::LeaseHeld {
                    key: key.to_owned(),
                });
            }
        }
        let owner = uuid::Uuid::new_v4();
        leases.insert(key.to_owned(), Lease { owner, expires_at });
        drop(leases);
        Ok(LeaseGuard {
            inner: Arc::downgrade(&self.inner),
            key: key.to_owned(),
            owner,
        })
    }

    pub async fn spawn<F>(&self, future: F) -> Result<(), TaskError>
    where
        F: Future<Output = ()> + Send + 'static,
    {
        if !self.is_accepting() {
            return Err(TaskError::Stopped);
        }
        let permit = self
            .inner
            .semaphore
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| TaskError::Stopped)?;
        if !self.is_accepting() {
            return Err(TaskError::Stopped);
        }
        let mut tasks = self.inner.tasks.lock().await;
        if !self.is_accepting() {
            return Err(TaskError::Stopped);
        }
        tasks.spawn(async move {
            let _permit = permit;
            future.await;
        });
        Ok(())
    }

    pub async fn shutdown(&self, timeout: Duration) -> ShutdownReport {
        self.inner.accepting.store(false, Ordering::Release);
        self.inner.semaphore.close();
        let deadline = tokio::time::Instant::now() + timeout;
        let mut tasks = self.inner.tasks.lock().await;
        let mut report = ShutdownReport {
            completed: 0,
            aborted: 0,
            timed_out: false,
        };
        loop {
            match tokio::time::timeout_at(deadline, tasks.join_next()).await {
                Ok(Some(_)) => report.completed += 1,
                Ok(None) => break,
                Err(_) => {
                    report.timed_out = true;
                    report.aborted = tasks.len();
                    tasks.abort_all();
                    while tasks.join_next().await.is_some() {}
                    break;
                }
            }
        }
        report
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use super::*;

    #[test]
    fn rejects_invalid_config() {
        assert!(matches!(
            TaskManager::new(TaskConfig::new(0, Duration::from_secs(1))),
            Err(TaskError::InvalidConfig(_))
        ));
        assert!(matches!(
            TaskManager::new(TaskConfig::new(1, Duration::ZERO)),
            Err(TaskError::InvalidConfig(_))
        ));
    }

    #[test]
    fn lease_is_exclusive_until_released_or_expired() {
        let manager =
            TaskManager::new(TaskConfig::new(2, Duration::from_millis(100))).expect("task manager");
        let now = Instant::now();

        let first = manager
            .claim_lease("nightly-scan", now)
            .expect("first claim");
        assert_eq!(first.key(), "nightly-scan");
        assert!(matches!(
            manager.claim_lease("nightly-scan", now + Duration::from_millis(50)),
            Err(TaskError::LeaseHeld { key }) if key == "nightly-scan"
        ));

        let second = manager
            .claim_lease("nightly-scan", now + Duration::from_millis(100))
            .expect("expired lease can be taken over");
        drop(first);
        assert!(
            manager
                .claim_lease("nightly-scan", now + Duration::from_millis(120))
                .is_err(),
            "stale guard must not release the new lease"
        );
        drop(second);
        assert!(manager
            .claim_lease("nightly-scan", now + Duration::from_millis(120))
            .is_ok());
    }

    #[tokio::test]
    async fn spawn_enforces_concurrency_and_shutdown_waits_for_tasks() {
        let manager =
            TaskManager::new(TaskConfig::new(2, Duration::from_secs(5))).expect("task manager");
        let (started_tx, mut started_rx) = tokio::sync::mpsc::unbounded_channel::<usize>();
        let (release_tx, release_rx) = tokio::sync::watch::channel(false);
        let active = Arc::new(AtomicUsize::new(0));
        let max_active = Arc::new(AtomicUsize::new(0));

        let make_task = |id: usize| {
            let started_tx = started_tx.clone();
            let mut release_rx = release_rx.clone();
            let active = Arc::clone(&active);
            let max_active = Arc::clone(&max_active);
            async move {
                let current = active.fetch_add(1, Ordering::SeqCst) + 1;
                max_active.fetch_max(current, Ordering::SeqCst);
                let _ = started_tx.send(id);
                while !*release_rx.borrow() {
                    if release_rx.changed().await.is_err() {
                        break;
                    }
                }
                active.fetch_sub(1, Ordering::SeqCst);
            }
        };

        for id in 0..2 {
            manager
                .spawn(make_task(id))
                .await
                .expect("spawn task within limit");
        }
        let mut pending_spawns = Vec::new();
        for id in 2..5 {
            let manager = manager.clone();
            let task = make_task(id);
            pending_spawns.push(tokio::spawn(async move { manager.spawn(task).await }));
        }

        let _first = tokio::time::timeout(Duration::from_secs(1), started_rx.recv())
            .await
            .expect("first task start")
            .expect("task id");
        let _second = tokio::time::timeout(Duration::from_secs(1), started_rx.recv())
            .await
            .expect("second task start")
            .expect("task id");
        assert!(
            tokio::time::timeout(Duration::from_millis(80), started_rx.recv())
                .await
                .is_err(),
            "concurrency limit must block a third task"
        );

        release_tx.send(true).expect("release tasks");
        for _ in 0..3 {
            tokio::time::timeout(Duration::from_secs(1), started_rx.recv())
                .await
                .expect("remaining task start")
                .expect("task id");
        }
        for spawner in pending_spawns {
            spawner
                .await
                .expect("spawner task")
                .expect("spawn task after release");
        }

        let report = manager.shutdown(Duration::from_secs(2)).await;
        assert_eq!(report.completed, 5);
        assert_eq!(report.aborted, 0);
        assert!(!report.timed_out);
        assert!(max_active.load(Ordering::SeqCst) <= 2);
        assert!(matches!(
            manager.spawn(async {}).await,
            Err(TaskError::Stopped)
        ));
    }

    #[tokio::test]
    async fn shutdown_aborts_tasks_after_timeout() {
        let manager =
            TaskManager::new(TaskConfig::new(1, Duration::from_secs(5))).expect("task manager");
        let (started_tx, started_rx) = tokio::sync::oneshot::channel::<()>();
        let started_tx = std::sync::Mutex::new(Some(started_tx));
        let started_tx = Arc::new(started_tx);
        let task_started = Arc::clone(&started_tx);
        manager
            .spawn(async move {
                let sender = task_started.lock().expect("lock").take();
                if let Some(sender) = sender {
                    let _ = sender.send(());
                }
                std::future::pending::<()>().await;
            })
            .await
            .expect("spawn task");
        started_rx.await.expect("task started");

        let report = tokio::time::timeout(
            Duration::from_secs(1),
            manager.shutdown(Duration::from_millis(80)),
        )
        .await
        .expect("shutdown must respect timeout");
        assert!(report.timed_out);
        assert_eq!(report.aborted, 1);
        assert_eq!(report.completed, 0);
    }
}
