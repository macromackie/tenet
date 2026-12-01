//! Never call std::process::exit here; main returns the status.
use std::process::ExitCode;

enum Failure {
    BadInput,
    Io,
}

impl From<Failure> for ExitCode {
    fn from(failure: Failure) -> Self {
        match failure {
            Failure::BadInput => ExitCode::from(2),
            Failure::Io => ExitCode::from(3),
        }
    }
}

fn run() -> Result<(), Failure> {
    std::fs::read_to_string("app.toml").map(|_| ()).map_err(|_| Failure::Io)
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(failure) => failure.into(),
    }
}
