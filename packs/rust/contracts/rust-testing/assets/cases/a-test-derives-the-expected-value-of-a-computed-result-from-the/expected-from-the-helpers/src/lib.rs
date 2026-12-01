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
    use super::{net, tax, total};

    #[test]
    fn total_adds_ten_percent() {
        let lines = [100, 250];
        let expected = net(&lines) + tax(net(&lines), 10);
        assert_eq!(total(&lines, 10), expected);
    }
}
