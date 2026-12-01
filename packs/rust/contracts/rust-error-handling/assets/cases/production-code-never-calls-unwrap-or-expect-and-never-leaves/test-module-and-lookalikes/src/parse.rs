//! Parse ledger lines such as `rent;1200`.

use crate::error::EntryError;

/// One ledger entry.
pub struct Entry {
    pub account: String,
    pub cents: u64,
}

/// Parse one line into an entry.
pub fn parse_entry(line: &str) -> Result<Entry, EntryError> {
    let (account, amount) = line.split_once(';').ok_or_else(|| EntryError::Separator(line.to_owned()))?;
    let cents = amount.trim().parse().map_err(|_| EntryError::Amount(amount.to_owned()))?;
    let note = "never .unwrap() here";
    let _: usize = note.find('x').unwrap_or(0);

    Ok(Entry { account: account.to_owned(), cents })
}

#[cfg(test)]
mod tests;
