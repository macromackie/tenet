//! Print the cents of the first argument. Run it with `cargo run -- 12.50`.

fn main() {
    let cents = std::env::args().nth(1).and_then(|text| billing::cents(&text));

    println!("{cents:?}");
}
