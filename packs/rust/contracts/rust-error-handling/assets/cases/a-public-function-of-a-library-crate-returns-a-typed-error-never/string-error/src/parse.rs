//! Parse ledger lines such as `rent;1200`.

/// One ledger entry.
pub struct Entry {
    pub account: String,
    pub cents: u64,
}

/// Parse one line into an entry.
pub fn parse_entry(line: &str) -> Result<Entry, String> {
    let (account, amount) = line.split_once(';').ok_or_else(|| format!("no `;` in {line:?}"))?;
    let cents = amount.trim().parse().map_err(|_| format!("bad amount {amount:?}"))?;

    Ok(Entry { account: account.to_owned(), cents })
}
