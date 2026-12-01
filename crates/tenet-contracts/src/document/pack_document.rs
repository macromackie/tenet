use std::{fs, path::Path};

use crate::{CONTRACT_FILE, Problem, parse_document, vocabulary::is_pack};

/// A `CONTRACT.md` as it was written for a pack: its text, and whether the file changed.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PackDocument {
    pub has_changed: bool,
    pub text: String,
}

/// Write `document`, as a pack ships it, to the `CONTRACT.md` of the contract folder `directory`,
/// with `pack: <pack>` as the last frontmatter key.
///
/// The folder is made when it is missing, and a file that already holds the text is not
/// rewritten. A document that already names a pack, or that does not parse once stamped, is a
/// problem, and nothing is written.
#[inline]
pub fn write_pack_document(
    root: &Path,
    directory: &str,
    document: &str,
    pack: &str,
) -> Result<PackDocument, Problem> {
    let path = format!("{directory}/{CONTRACT_FILE}");

    if !is_pack(pack) {
        return Err(Problem::new(
            &path,
            format!("the pack {pack:?} is not written `<pack>@<version>`"),
        ));
    }

    if parse_document(&path, document)?.pack.is_some() {
        return Err(Problem::new(
            &path,
            "the shipped document already names a pack".to_owned(),
        ));
    }

    let text = add_pack_key(document, pack);

    if parse_document(&path, &text)?.pack.as_deref() != Some(pack) {
        return Err(Problem::new(
            &path,
            "the `pack` key does not fit in the document's frontmatter".to_owned(),
        ));
    }

    let disk = root.join(&path);

    if fs::read_to_string(&disk).is_ok_and(|current| current == text) {
        return Ok(PackDocument {
            has_changed: false,
            text,
        });
    }

    if let Some(parent) = disk.parent() {
        fs::create_dir_all(parent).map_err(|error| Problem::from_io(&path, &error))?;
    }

    fs::write(&disk, &text).map_err(|error| Problem::from_io(&path, &error))?;
    Ok(PackDocument {
        has_changed: true,
        text,
    })
}

/// The document with `pack: <pack>` added just before the line that closes its frontmatter.
fn add_pack_key(document: &str, pack: &str) -> String {
    let mut stamped = String::with_capacity(document.len().saturating_add(pack.len()));
    let mut has_opened = false;
    let mut has_closed = false;

    for line in document.split_inclusive('\n') {
        if line.trim_end() == "---" && has_opened && !has_closed {
            stamped.push_str("pack: ");
            stamped.push_str(pack);
            stamped.push('\n');
            has_closed = true;
        }

        has_opened = true;
        stamped.push_str(line);
    }

    stamped
}
