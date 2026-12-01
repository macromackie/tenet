//! Totals over the ledger shards.

use std::collections::HashMap;

pub enum LedgerError {
    Shard { shard: usize, message: String },
}

pub trait Shard {
    fn count(&self) -> Result<u64, String>;
}

/// The number of entries in every shard.
pub fn total_entries(shards: &[Box<dyn Shard>]) -> Result<u64, LedgerError> {
    let mut total = 0;

    for (shard, source) in shards.iter().enumerate() {
        total += source.count().map_err(|message| LedgerError::Shard { shard, message })?;
    }

    Ok(total)
}

/// How often a word was seen; a word never seen has count zero.
pub fn seen(counts: &HashMap<String, u64>, word: &str) -> u64 {
    counts.get(word).copied().unwrap_or(0)
}
