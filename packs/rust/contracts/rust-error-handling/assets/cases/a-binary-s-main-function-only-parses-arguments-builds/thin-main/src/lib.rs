//! A ledger of accounts and amounts.

mod error;
mod parse;

pub use error::EntryError;
pub use parse::{Entry, parse_entry};
