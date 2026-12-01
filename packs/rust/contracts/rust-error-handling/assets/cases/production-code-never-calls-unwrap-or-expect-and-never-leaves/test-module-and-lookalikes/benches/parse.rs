//! Parse benchmarks.

fn main() {
    dbg!(ledger::parse_entry("rent;1200").unwrap().cents);
}
