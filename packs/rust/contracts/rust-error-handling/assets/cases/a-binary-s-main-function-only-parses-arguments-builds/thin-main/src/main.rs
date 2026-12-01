//! Print the cents of a ledger line. Run it with `cargo run -- 'rent;1200'`.

use std::process::ExitCode;

fn main() -> ExitCode {
    let line = std::env::args().nth(1).unwrap_or_default();

    match ledger::parse_entry(&line) {
        Ok(entry) => {
            println!("{}", entry.cents);

            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");

            ExitCode::FAILURE
        }
    }
}
