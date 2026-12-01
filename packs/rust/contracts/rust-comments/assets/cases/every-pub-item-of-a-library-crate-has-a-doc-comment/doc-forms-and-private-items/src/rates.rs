//! Carrier rates.

/** A carrier's rate. */
#[derive(Debug)]
/// It holds cents per gram.
#[non_exhaustive]
pub struct Rate {
    /// Cents per gram.
    pub cents_per_gram: u64,
}

pub(crate) fn round(cents: u64) -> u64 {
    cents
}

fn helper() -> u64 {
    pub struct Local;

    round(1)
}

#[cfg(test)]
mod tests {
    pub fn sample() -> u64 {
        super::helper()
    }
}
