//! Render a comment and store an attachment.

use std::{fs, io, path::Path};

use uuid::Uuid;

pub fn comment_html(body: &str) -> String {
    format!("<p class=\"comment\">{}</p>", html_escape::encode_text(body))
}

/// Store the bytes under a new key and return the key.
pub fn store_attachment(folder: &Path, _filename: &str, bytes: &[u8]) -> io::Result<String> {
    let key = Uuid::new_v4().to_string();

    fs::write(folder.join(&key), bytes)?;

    Ok(key)
}
