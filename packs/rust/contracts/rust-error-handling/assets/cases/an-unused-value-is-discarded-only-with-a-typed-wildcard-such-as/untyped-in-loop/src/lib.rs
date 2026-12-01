//! A ledger of accounts and amounts.

mod error;
mod parse;
pub mod notify;

pub use error::EntryError;
pub use parse::{Entry, parse_entry};
