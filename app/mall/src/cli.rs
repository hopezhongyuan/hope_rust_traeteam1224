use std::fmt;

pub const USAGE: &str = "usage: mall <serve|migrate|verify|--help>
  serve    start the single mall process (buyer, supplier, admin hosts + callbacks + in-process tasks)
  migrate  run database migrations (not implemented in I0-01)
  verify   verify database schema (not implemented in I0-01)
  --help   show this help";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Command {
    Serve,
    Migrate,
    Verify,
    Help,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliError {
    pub message: String,
}

impl fmt::Display for CliError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for CliError {}

pub fn parse<I>(args: I) -> Result<Command, CliError>
where
    I: IntoIterator<Item = String>,
{
    let mut args = args.into_iter();
    let Some(first) = args.next() else {
        return Err(CliError {
            message: format!("missing command; {USAGE}"),
        });
    };
    if args.next().is_some() {
        return Err(CliError {
            message: format!("unexpected extra arguments; {USAGE}"),
        });
    }
    match first.as_str() {
        "serve" => Ok(Command::Serve),
        "migrate" => Ok(Command::Migrate),
        "verify" => Ok(Command::Verify),
        "-h" | "--help" | "help" => Ok(Command::Help),
        other => Err(CliError {
            message: format!("unknown command {other:?}; {USAGE}"),
        }),
    }
}

pub async fn run<I>(args: I) -> i32
where
    I: IntoIterator<Item = String>,
{
    let command = match parse(args) {
        Ok(command) => command,
        Err(error) => {
            eprintln!("{error}");
            return 2;
        }
    };

    match command {
        Command::Help => {
            println!("{USAGE}");
            0
        }
        Command::Serve => match crate::bootstrap::run().await {
            Ok(()) => 0,
            Err(crate::bootstrap::StartupError::Config(error)) => {
                eprintln!("configuration error: {error}");
                2
            }
            Err(error) => {
                eprintln!("startup error: {error}");
                1
            }
        },
        Command::Migrate => match crate::migrate::run() {
            Ok(()) => 0,
            Err(error) => {
                eprintln!("mall migrate: {error}");
                2
            }
        },
        Command::Verify => match crate::verify::run() {
            Ok(()) => 0,
            Err(error) => {
                eprintln!("mall verify: {error}");
                2
            }
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn parses_known_commands() {
        assert_eq!(parse(args(&["serve"])), Ok(Command::Serve));
        assert_eq!(parse(args(&["migrate"])), Ok(Command::Migrate));
        assert_eq!(parse(args(&["verify"])), Ok(Command::Verify));
        assert_eq!(parse(args(&["--help"])), Ok(Command::Help));
        assert_eq!(parse(args(&["-h"])), Ok(Command::Help));
    }

    #[test]
    fn rejects_missing_extra_and_unknown_commands() {
        let missing = parse(args(&[])).expect_err("missing command must fail");
        assert!(missing.message.contains("usage"));

        let extra = parse(args(&["serve", "extra"])).expect_err("extra args must fail");
        assert!(extra.message.contains("usage"));

        let unknown = parse(args(&["bogus"])).expect_err("unknown command must fail");
        assert!(unknown.message.contains("usage"));
    }
}
