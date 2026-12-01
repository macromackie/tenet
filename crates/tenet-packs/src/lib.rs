//! Embedded packs and the one-way sync into a project.
//!
//! A pack is Tenet's built-in view of one language, written as ordinary contract folders. The
//! build embeds every pack under the workspace's `packs/` folder, so syncing needs no network.
//! [`sync_packs`] copies each pack contract that applies into the project's root `.contracts/`
//! folder. Sync owns what the pack shipped and never touches what the project owns.

extern crate alloc;

mod catalog;
mod embedded;
mod pack;
mod pack_contract;
mod pack_file;
mod pack_table;
mod sync;

pub use catalog::{Catalog, sync_packs};
pub use pack_file::PackFile;
pub use pack_table::ConfigChange;
pub use sync::{PackSync, Removed};
