//! Print the cents of a ledger line. Run it with `cargo run -- 'rent;1200'`.

use std::process::ExitCode;

fn run(line: &str) -> Result<u64, ledger::EntryError> {
    Ok(ledger::parse_entry(line)?.cents)
}

fn main() -> ExitCode {
    let result = run(&std::env::args().nth(1).unwrap_or_default());

    if let Err(error) = &result {
        eprintln!("{error}");
    }

    result.map_or(ExitCode::FAILURE, |cents| {
        println!("{cents}");

        ExitCode::SUCCESS
    })
}
