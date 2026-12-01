//! Post a ledger line. Run it with `cargo run -- 'rent;1200'`.

use std::process::ExitCode;

fn main() -> ExitCode {
    let line = std::env::args().nth(1).unwrap_or_default();

    for _attempt in 0..3 {
        if let Ok(entry) = ledger::parse_entry(&line) {
            if entry.cents > 1_000_000 {
                eprintln!("refusing an entry above ten thousand");

                return ExitCode::FAILURE;
            }

            println!("{}", entry.cents);

            return ExitCode::SUCCESS;
        }

        std::thread::sleep(std::time::Duration::from_millis(100));
    }

    ExitCode::FAILURE
}
