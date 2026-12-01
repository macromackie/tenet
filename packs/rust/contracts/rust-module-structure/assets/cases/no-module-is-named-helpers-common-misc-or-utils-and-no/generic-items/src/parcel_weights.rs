//! Parcel weights.

pub const ITEM: u32 = 500;

pub struct Manager {
    pub limit: u32,
}

pub fn data(weights: &[u32]) -> u32 {
    weights.iter().sum()
}
