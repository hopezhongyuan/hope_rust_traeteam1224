mod bootstrap;
mod cli;
mod config;
mod http;
mod migrate;
mod pg;
mod sha256;
mod shutdown;
mod tasks;
mod telemetry;
mod verify;

#[tokio::main]
async fn main() {
    let exit_code = cli::run(std::env::args().skip(1)).await;
    std::process::exit(exit_code);
}
