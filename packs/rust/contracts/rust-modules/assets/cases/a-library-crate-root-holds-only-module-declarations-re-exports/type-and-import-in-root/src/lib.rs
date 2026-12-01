//! Parse amounts of money.

mod parse;

use core::fmt;

/// An amount in cents.
pub struct Cents(pub u64);

impl fmt::Display for Cents {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} cents", self.0)
    }
}
