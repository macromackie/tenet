//! Parse ledger lines such as `rent;1200`.

use crate::error::EntryError;

/// One ledger entry.
pub struct Entry {
    pub account: String,
    pub cents: u64,
}

/// Parse one line into an entry.
pub fn parse_entry(line: &str) -> Result<Entry, crate::error::EntryError> {
    let (account, amount) = line.split_once(';').ok_or_else(|| EntryError::Separator(line.to_owned()))?;
    let cents = amount.trim().parse().map_err(|_| EntryError::Amount(amount.to_owned()))?;

    Ok(Entry { account: account.to_owned(), cents })
}

/// Parse many lines.
pub fn parse_all(lines: &[&str]) -> Result<Vec<Entry>, EntryError> {
    lines.iter().map(|line| parse_entry(line)).collect()
}

fn describe(line: &str) -> Result<String, String> {
    parse_entry(line).map(|entry| entry.account).map_err(|error| error.to_string())
}
