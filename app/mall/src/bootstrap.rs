use std::fmt;

use tokio::net::TcpListener;

use crate::config::{Config, ConfigError};
use crate::http;
use crate::shutdown::{self, Readiness};
use crate::tasks::{TaskConfig, TaskError, TaskManager};
use crate::telemetry::{self, TelemetryError};

#[derive(Debug)]
pub enum StartupError {
    Config(ConfigError),
    Telemetry(TelemetryError),
    Tasks(TaskError),
    Io(std::io::Error),
}

impl fmt::Display for StartupError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(error) => write!(formatter, "{error}"),
            Self::Telemetry(error) => write!(formatter, "{error}"),
            Self::Tasks(error) => write!(formatter, "{error}"),
            Self::Io(error) => write!(formatter, "{error}"),
        }
    }
}

impl std::error::Error for StartupError {}

impl From<ConfigError> for StartupError {
    fn from(error: ConfigError) -> Self {
        Self::Config(error)
    }
}

impl From<TelemetryError> for StartupError {
    fn from(error: TelemetryError) -> Self {
        Self::Telemetry(error)
    }
}

impl From<TaskError> for StartupError {
    fn from(error: TaskError) -> Self {
        Self::Tasks(error)
    }
}

impl From<std::io::Error> for StartupError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

pub async fn run() -> Result<(), StartupError> {
    let config = Config::from_env()?;
    telemetry::init(config.log_format)?;

    tracing::info!(
        environment = %config.environment,
        contract_baseline = mall_adapters::contract_baseline(),
        bind_addr = %config.bind_addr,
        buyer_host = %config.buyer_host,
        supplier_host = %config.supplier_host,
        admin_host = %config.admin_host,
        drain_timeout_secs = config.drain_timeout.as_secs(),
        task_concurrency = config.task_concurrency,
        task_lease_secs = config.task_lease_ttl.as_secs(),
        "mall starting"
    );

    let readiness = Readiness::new(true);
    let task_config = TaskConfig::new(config.task_concurrency, config.task_lease_ttl);
    let tasks = TaskManager::new(task_config)?;
    tracing::info!(
        concurrency_limit = task_config.concurrency_limit,
        lease_ttl_secs = task_config.lease_ttl.as_secs(),
        registered_jobs = 0,
        "background task skeleton started"
    );

    let router = http::build_router(config.clone(), readiness.clone());
    let listener = TcpListener::bind(config.bind_addr).await?;
    let drain_timeout = config.drain_timeout;
    let shutdown_signal = shutdown::signal();
    shutdown::serve(
        listener,
        router,
        readiness,
        tasks,
        drain_timeout,
        shutdown_signal,
    )
    .await?;

    tracing::info!("mall stopped");
    Ok(())
}
