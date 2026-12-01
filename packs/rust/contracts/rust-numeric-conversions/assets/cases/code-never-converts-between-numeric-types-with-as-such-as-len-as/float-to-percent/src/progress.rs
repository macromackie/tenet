//! Upload progress.

/// The share of bytes sent, in whole percent.
pub fn percent(sent: f64, total: f64) -> u32 {
    (sent / total * 100.0) as u32
}
