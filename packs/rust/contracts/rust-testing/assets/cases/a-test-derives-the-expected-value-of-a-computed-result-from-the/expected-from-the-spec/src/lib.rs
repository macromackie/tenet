//! Price quotes.

/// The sum of the lines.
pub fn net(lines: &[u64]) -> u64 {
    lines.iter().sum()
}

/// The tax on `net` at `rate` percent, rounded down.
pub fn tax(net: u64, rate: u64) -> u64 {
    net * rate / 100
}

/// The total of the lines with tax at `rate` percent.
pub fn total(lines: &[u64], rate: u64) -> u64 {
    let net = net(lines);
    net + tax(net, rate)
}

#[cfg(test)]
mod tests {
    use super::total;

    #[test]
    fn total_adds_ten_percent() {
        assert_eq!(total(&[100, 250], 10), 385);
    }
}
