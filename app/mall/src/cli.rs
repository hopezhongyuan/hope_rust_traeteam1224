use std::fmt;

use crate::migrate::MigrateMode;

pub const USAGE: &str = "usage: mall <serve|migrate|verify|--help>
  serve    start the single mall process (buyer, supplier, admin hosts + callbacks + in-process tasks)
  migrate  run database migrations once (target from PGHOST, PGPORT, PGUSER, PGDATABASE)
             --status   list applied and pending migrations without changing anything
             --dry-run  show what would be applied without changing anything
  verify   run B2B-Verify.sql then compare catalog (70 tables / 571 columns / 451 constraints /
           135 policies / 9 roles (all non-system roles + LOGIN/SUPERUSER/BYPASSRLS/CREATEROLE/
           CREATEDB/REPLICATION/INHERIT/CONNLIMIT/VALID UNTIL) / RLS FORCE / owners (uniform owner
           alias only) / table+column+function+schema ACL incl owner explicit ACL / indexes /
           triggers / functions / default ACL / all non-system role memberships incl options
           (baseline: 7 mall_* -> mall_app with admin=false, inherit=false, set=true; grantor
           must be the baseline owner or a legal environment role); search_path=pg_catalog).
           Not covered: mall views/sequences, other schemas, new schemas, extensions, other role
           attributes. target from PGHOST, PGPORT, PGUSER, PGDATABASE;
           exit 0 pass / 1 script failed / 3 catalog mismatch
  --help   show this help";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Command {
    Serve,
    Migrate(MigrateMode),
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

fn extra_arguments() -> CliError {
    CliError {
        message: format!("unexpected extra arguments; {USAGE}"),
    }
}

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
    match first.as_str() {
        "serve" => {
            if args.next().is_some() {
                return Err(extra_arguments());
            }
            Ok(Command::Serve)
        }
        "migrate" => {
            let mode = match args.next().as_deref() {
                None => MigrateMode::Apply,
                Some("--status") => MigrateMode::Status,
                Some("--dry-run") => MigrateMode::DryRun,
                Some(other) => {
                    return Err(CliError {
                        message: format!("unknown migrate option {other:?}; {USAGE}"),
                    })
                }
            };
            if args.next().is_some() {
                return Err(extra_arguments());
            }
            Ok(Command::Migrate(mode))
        }
        "verify" => {
            if args.next().is_some() {
                return Err(extra_arguments());
            }
            Ok(Command::Verify)
        }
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
        Command::Migrate(mode) => match crate::migrate::run(mode).await {
            Ok(()) => 0,
            Err(error) => {
                eprintln!("mall migrate: {error}");
                error.exit_code()
            }
        },
        Command::Verify => match crate::verify::run().await {
            Ok(()) => 0,
            Err(error) => {
                eprintln!("mall verify: {error}");
                error.exit_code()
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
        assert_eq!(
            parse(args(&["migrate"])),
            Ok(Command::Migrate(MigrateMode::Apply))
        );
        assert_eq!(
            parse(args(&["migrate", "--status"])),
            Ok(Command::Migrate(MigrateMode::Status))
        );
        assert_eq!(
            parse(args(&["migrate", "--dry-run"])),
            Ok(Command::Migrate(MigrateMode::DryRun))
        );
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

        let migrate_extra =
            parse(args(&["migrate", "--status", "extra"])).expect_err("extra args must fail");
        assert!(migrate_extra.message.contains("usage"));

        let migrate_unknown =
            parse(args(&["migrate", "--bogus"])).expect_err("unknown option must fail");
        assert!(migrate_unknown.message.contains("usage"));

        let unknown = parse(args(&["bogus"])).expect_err("unknown command must fail");
        assert!(unknown.message.contains("usage"));
    }
}
