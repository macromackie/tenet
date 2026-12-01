//! Price quotes.

fn net(lines: &[u64]) -> u64 {
    lines.iter().sum()
}

fn tax(net: u64, rate: u64) -> u64 {
    net * rate / 100
}

/// The total of the lines with tax at `rate` percent.
pub fn total(lines: &[u64], rate: u64) -> u64 {
    let net = net(lines);
    net + tax(net, rate)
}
