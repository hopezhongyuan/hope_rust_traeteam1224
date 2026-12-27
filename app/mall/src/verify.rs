use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotImplemented;

impl fmt::Display for NotImplemented {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("not implemented in I0-01; verification tooling lands in I0-02")
    }
}

impl std::error::Error for NotImplemented {}

pub fn run() -> Result<(), NotImplemented> {
    Err(NotImplemented)
}
