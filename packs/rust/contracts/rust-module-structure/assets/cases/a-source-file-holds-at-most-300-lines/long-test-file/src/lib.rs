//! Ledger.

pub fn balance(entries: &[i64]) -> i64 {
    entries.iter().sum()
}
