//! Parse amounts of money.
#![no_std]

extern crate alloc;

pub mod parse;

pub use parse::{parse_cents as cents};

#[cfg(test)]
mod tests {
    #[test]
    fn parses() {
        assert_eq!(super::cents("1.05"), Some(105));
    }
}
