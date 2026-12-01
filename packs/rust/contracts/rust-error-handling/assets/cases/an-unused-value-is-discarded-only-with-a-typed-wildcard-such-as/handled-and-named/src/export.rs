//! Export entries.

use std::io::{self, Write};

use crate::Entry;

/// Write one entry, and flush on a best-effort basis.
pub fn write_entry(out: &mut impl Write, entry: &Entry) -> io::Result<()> {
    writeln!(out, "{};{}", entry.account, entry.cents)?;

    if let Err(error) = out.flush() {
        eprintln!("flushing the export: {error}");
    }

    let (_account, cents) = (&entry.account, entry.cents);
    let _guard = cents;

    match cents {
        0 => Ok(()),
        _ => Ok(()),
    }
}
