//! Parcel weights.

pub struct DataManager {
    pub limit: u32,
}

pub fn item_total(weights: &[u32]) -> u32 {
    weights.iter().sum()
}

impl Iterator for DataManager {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        self.limit.checked_sub(1)
    }
}
