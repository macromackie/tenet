//! Print a zone. Run it with `cargo run -- <postal code>`.

pub fn parse(text: &str) -> u32 {
    text.parse().unwrap_or(0)
}

fn main() {
    println!("{}", shipping::zones::zone(parse("12345")));
}
