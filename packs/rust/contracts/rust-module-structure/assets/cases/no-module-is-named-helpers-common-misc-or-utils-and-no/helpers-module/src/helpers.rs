//! Shared code.

/// Round to the nearest 10 grams.
pub fn round_grams(weight: u32) -> u32 {
    (weight + 5) / 10 * 10
}
