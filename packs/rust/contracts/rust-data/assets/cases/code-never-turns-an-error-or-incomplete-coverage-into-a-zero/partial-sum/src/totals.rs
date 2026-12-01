//! Totals over the ledger shards.

pub trait Shard {
    fn count(&self) -> Result<u64, String>;
}

/// The number of entries in every shard.
pub fn total_entries(shards: &[Box<dyn Shard>]) -> u64 {
    shards.iter().filter_map(|shard| shard.count().ok()).sum()
}
