//! Invoices and their totals. A `pub mod` here would leak the module tree.

mod invoice {
    /// An invoice with its line amounts in cents.
    pub struct Invoice {
        pub lines: Vec<u64>,
    }
}

pub use invoice::Invoice;

/// The text this module never declares.
pub const NOTE: &str = "pub mod invoice;";

#[cfg(test)]
mod tests {
    use super::Invoice;

    #[test]
    fn holds_lines() {
        assert_eq!(Invoice { lines: vec![1] }.lines, vec![1]);
    }
}
