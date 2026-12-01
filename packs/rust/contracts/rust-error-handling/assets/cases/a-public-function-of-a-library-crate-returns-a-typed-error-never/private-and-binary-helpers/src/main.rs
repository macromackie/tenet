//! Print the account of a line. Run it with `cargo run -- 'rent;1200'`.

fn run(line: &str) -> Result<String, Box<dyn std::error::Error>> {
    Ok(ledger::parse_entry(line)?.account)
}

fn main() -> std::process::ExitCode {
    match run(&std::env::args().nth(1).unwrap_or_default()) {
        Ok(account) => {
            println!("{account}");

            std::process::ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");

            std::process::ExitCode::FAILURE
        }
    }
}
