//! Order totals.

/// The total of every line.
#[expect(clippy::too_many_lines, clippy::cast_possible_truncation, reason = "One table of tax rules.")]
#[cfg_attr(test, allow(clippy::unwrap_used, reason = "Tests fail loudly on purpose."))]
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}

/// Options of the order command.
#[derive(Debug)]
#[non_exhaustive]
pub struct Options {
    /// Allow amounts that start with a hyphen.
    pub allow_negative: bool,
}

/// The attribute this file never writes.
pub const AVOIDED: &str = "#[allow(dead_code)]";
