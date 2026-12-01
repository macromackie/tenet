//! The shipping command.

fn main() {
    let order_cents = std::env::args().nth(1).and_then(|text| text.parse().ok()).unwrap_or(0);

    println!("{}", shipping::shipping_cents(order_cents));
}
