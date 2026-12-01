//! Currency conversion.

use std::collections::HashMap;

/// Converts cents between currencies.
pub struct Converter {
    rates: HashMap<String, u64>,
}

impl Converter {
    /// A converter with rates in millionths of one euro.
    pub fn new(rates: &[(&str, u64)]) -> Self {
        Self { rates: rates.iter().map(|(code, rate)| (code.to_string(), *rate)).collect() }
    }

    /// The euro cents that `cents` of `code` are worth, or an error text for an unknown code.
    pub fn to_euro(&self, code: &str, cents: u64) -> Result<u64, String> {
        let rate = self.rates.get(code).ok_or_else(|| format!("no rate for {code}"))?;
        Ok(round_half_up(cents * rate, 1_000_000))
    }
}

fn round_half_up(value: u64, divisor: u64) -> u64 {
    (value + divisor / 2) / divisor
}

#[cfg(test)]
mod tests {
    use super::Converter;

    #[test]
    fn converts_to_euro_cents() {
        let converter = Converter::new(&[("USD", 920_000)]);
        assert_eq!(converter.to_euro("USD", 1000), Ok(920));
    }

    #[test]
    fn unknown_code_is_an_error() {
        let converter = Converter::new(&[]);
        assert!(converter.to_euro("USD", 1000).is_err());
    }
}
