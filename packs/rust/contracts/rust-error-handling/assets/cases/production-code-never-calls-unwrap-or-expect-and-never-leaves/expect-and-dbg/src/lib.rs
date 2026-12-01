//! A ledger of accounts and amounts.

mod error;
mod parse;
pub mod total;

pub use error::EntryError;
pub use parse::{Entry, parse_entry};
