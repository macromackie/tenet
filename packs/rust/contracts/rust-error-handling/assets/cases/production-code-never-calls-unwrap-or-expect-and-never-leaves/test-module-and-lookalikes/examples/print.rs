//! Print one entry. Run it with `cargo run --example print`.

fn main() {
    println!("{}", ledger::parse_entry("rent;1200").expect("valid").cents);
}
