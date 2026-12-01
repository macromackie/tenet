//! Print the total of a ledger file. Run it with `cargo run -- ledger.txt`.

use std::process::ExitCode;

fn main() -> ExitCode {
    let Some(path) = std::env::args().nth(1) else {
        return ExitCode::FAILURE;
    };
    let Ok(text) = std::fs::read_to_string(path) else {
        return ExitCode::FAILURE;
    };
    let mut total: u64 = 0;

    for line in text.lines() {
        let Some((_, amount)) = line.split_once(';') else {
            return ExitCode::FAILURE;
        };
        let Ok(cents) = amount.trim().parse::<u64>() else {
            return ExitCode::FAILURE;
        };

        total = total.saturating_add(cents);
    }

    println!("{total}");

    ExitCode::SUCCESS
}
