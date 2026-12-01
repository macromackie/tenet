//! Record ids.

use std::{collections::hash_map::DefaultHasher, hash::{Hash, Hasher}};

/// The id of a new note.
pub fn new_note_id(title: &str, author: u64) -> String {
    let mut hasher = DefaultHasher::new();

    title.hash(&mut hasher);
    author.hash(&mut hasher);

    format!("{:016x}", hasher.finish())
}
