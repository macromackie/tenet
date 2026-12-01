//! Upload workers.

/// How many uploads run at once.
pub struct Workers {
    count: u32,
}

impl Workers {
    /// One slot per worker.
    pub fn slots(&self) -> Option<Vec<bool>> {
        Some(vec![false; usize::try_from(self.count).ok()?])
    }

    /// Tell whether `busy` workers fill every slot.
    pub fn is_full(&self, busy: usize) -> bool {
        usize::try_from(self.count).is_ok_and(|count| busy >= count)
    }
}
