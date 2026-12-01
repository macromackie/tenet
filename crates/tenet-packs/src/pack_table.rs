use std::{fs, io, path::Path};

use tenet_contracts::{CONFIG_FILE, Problem};

/// The ways a `[pack]` header is written, with spaces left out.
const PACK_HEADERS: [&str; 3] = ["[pack]", "[\"pack\"]", "['pack']"];

/// What one sync did to `tenet.toml`.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ConfigChange {
    /// A new file was written with the `[pack]` table alone.
    Created,
    /// The file was left as it was.
    #[default]
    Unchanged,
    /// `use` was written into the file that was there: into its `[pack]` table, or in a new one
    /// at its end.
    Updated,
}

/// Write `use = uses` into the `[pack]` table of `tenet.toml` at `root`.
///
/// Nothing else in the file changes. A file with no `[pack]` header gets the table at its end,
/// and a missing file is created with that table alone.
pub(crate) fn write_pack_table(root: &Path, uses: &[String]) -> Result<ConfigChange, Problem> {
    let line = format!("use = {}\n", toml::Value::from(uses.to_vec()));
    let path = root.join(CONFIG_FILE);
    let (text, change) = match fs::read_to_string(&path) {
        Ok(existing) => (insert_use(&existing, &line), ConfigChange::Updated),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            (format!("[pack]\n{line}"), ConfigChange::Created)
        },
        Err(error) => return Err(Problem::from_io(CONFIG_FILE, &error)),
    };
    fs::write(&path, text).map_err(|error| Problem::from_io(CONFIG_FILE, &error))?;
    Ok(change)
}

/// `existing` with the `use` line right under its `[pack]` header, or with a `[pack]` table that
/// holds it at the end when no header is written.
fn insert_use(existing: &str, line: &str) -> String {
    let mut end = 0_usize;

    for written in existing.split_inclusive('\n') {
        end = end.saturating_add(written.len());
        let header: String = written
            .split('#')
            .next()
            .unwrap_or_default()
            .split_whitespace()
            .collect();

        if PACK_HEADERS.contains(&header.as_str()) {
            let (head, tail) = existing.split_at(end);
            let newline = if head.ends_with('\n') { "" } else { "\n" };

            return format!("{head}{newline}{line}{tail}");
        }
    }

    // One blank line parts the new table from what the file already holds.
    let separator = if existing.is_empty() {
        ""
    } else if existing.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    format!("{existing}{separator}[pack]\n{line}")
}
