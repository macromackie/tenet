//! Cart items.

/// A line with a positive quantity.
pub struct Line {
    pub quantity: u32,
    sku: String,
}
