use std::fmt;

use tracing_subscriber::EnvFilter;

use crate::config::LogFormat;

#[derive(Debug)]
pub struct TelemetryError {
    message: String,
}

impl TelemetryError {
    fn new(error: &dyn fmt::Display) -> Self {
        Self {
            message: error.to_string(),
        }
    }
}

impl fmt::Display for TelemetryError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "failed to initialize telemetry: {}",
            self.message
        )
    }
}

impl std::error::Error for TelemetryError {}

pub fn init(format: LogFormat) -> Result<(), TelemetryError> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    match format {
        LogFormat::Json => tracing_subscriber::fmt()
            .json()
            .flatten_event(true)
            .with_env_filter(filter)
            .with_target(true)
            .try_init()
            .map_err(|error| TelemetryError::new(&error)),
        LogFormat::Pretty => tracing_subscriber::fmt()
            .with_env_filter(filter)
            .with_target(true)
            .try_init()
            .map_err(|error| TelemetryError::new(&error)),
    }
}
