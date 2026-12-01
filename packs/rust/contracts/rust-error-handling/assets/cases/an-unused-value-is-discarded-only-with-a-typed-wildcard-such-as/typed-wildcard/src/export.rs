//! Export entries.

use std::io::{self, Write};

use crate::Entry;

/// Write one entry, and flush on a best-effort basis.
pub fn write_entry(out: &mut impl Write, entry: &Entry) -> io::Result<()> {
    writeln!(out, "{};{}", entry.account, entry.cents)?;

    let _: io::Result<()> = out.flush();

    Ok(())
}
