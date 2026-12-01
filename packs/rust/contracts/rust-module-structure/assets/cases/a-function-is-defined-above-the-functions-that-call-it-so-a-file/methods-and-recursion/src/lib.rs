//! Price quotes.

fn gcd(a: u64, b: u64) -> u64 {
    if b == 0 { a } else { gcd(b, a % b) }
}

/// Lines to be priced.
pub struct Quote {
    lines: Vec<u64>,
    rate: u64,
}

impl Quote {
    /// A quote for `lines` with tax at `rate` percent.
    pub fn new(lines: Vec<u64>, rate: u64) -> Self {
        Self { lines, rate }
    }

    fn net(&self) -> u64 {
        self.lines.iter().sum()
    }

    fn tax(&self) -> u64 {
        self.net() * self.rate / 100
    }

    /// The total with tax.
    pub fn total(&self) -> u64 {
        self.net() + self.tax()
    }

    /// The tax share of the total as a reduced fraction.
    pub fn tax_share(&self) -> (u64, u64) {
        let divisor = gcd(self.tax(), self.total());
        (self.tax() / divisor, self.total() / divisor)
    }
}
