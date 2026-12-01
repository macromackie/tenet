use core::ops::Range;
use std::path::Path;

use super::json_file::{build_asset_file, read_text, write_text};
use crate::{
    Problem,
    document::find_headings,
    vocabulary::{slice_lines, split_lines},
};

/// The heading level of a section of the notes, `## `.
const SECTION_LEVEL: u8 = 2;

/// The path of a keeper's notes under a contract's `assets/` folder.
pub const NOTES_FILE: &str = "notes.md";

/// The largest `notes.md`, in bytes.
pub const NOTES_BYTES: usize = 0x4000;

/// The three optional sections of `notes.md`, in the order they must come.
pub const NOTES_SECTIONS: [&str; 3] = ["Scope", "Answers", "Learned"];

/// The `## Answers` item for one answer from a person: the date, who, the question and the
/// answer, on one line.
#[inline]
#[must_use]
pub fn answer_item(date: &str, who: &str, question: &str, answer: &str) -> String {
    let flat = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
    format!(
        "- {date}, {}: {} Answer: {}",
        flat(who),
        flat(question),
        flat(answer)
    )
}

/// Append one item to the `## Answers` section of `notes`, creating the file or the section
/// in its place between `## Scope` and `## Learned`. Only this section changes.
#[inline]
pub fn append_answer(path: &str, notes: Option<&str>, item: &str) -> Result<String, Problem> {
    let text = notes.unwrap_or_default();
    let lines = split_lines(text);
    let headings: Vec<_> = find_headings(&lines, 0)
        .into_iter()
        .filter(|heading| heading.level == SECTION_LEVEL)
        .collect();
    let answers = headings
        .iter()
        .position(|heading| heading.text == "Answers");
    let start_of = |index: usize| lines.get(index).map_or(text.len(), |line| line.start);
    let edited = if let Some(position) = answers {
        let heading = headings.get(position).map_or(0, |found| found.index);
        let next = headings
            .get(position.saturating_add(1))
            .map(|found| found.index);
        let end = next.unwrap_or(lines.len());
        let body = slice_lines(text, &lines, heading.saturating_add(1), end).trim();
        let separator = if body.is_empty() { "" } else { "\n" };
        let tail = if next.is_some() { "\n" } else { "" };
        let section = format!("## Answers\n\n{body}{separator}{item}\n{tail}");
        replace_range_in(text, start_of(heading)..start_of(end), &section)
    } else {
        let learned = headings.iter().find(|heading| heading.text == "Learned");
        let section = format!("## Answers\n\n{item}\n");

        match learned {
            Some(found) => {
                let at = start_of(found.index);
                replace_range_in(text, at..at, &format!("{section}\n"))
            },
            None if text.trim().is_empty() => section,
            None => format!("{}\n\n{section}", text.trim_end()),
        }
    };
    check_notes(path, &edited)?;
    Ok(edited)
}

/// Check that `notes.md` stays within 16 kibibytes and has only its three sections, in order.
#[inline]
pub fn check_notes(path: &str, text: &str) -> Result<(), Problem> {
    if text.len() > NOTES_BYTES {
        return Err(
            Problem::new(path, "the notes are larger than 16 KiB".to_owned())
                .with_help("Shorten `## Learned`; the keeper may rewrite it."),
        );
    }

    let lines = split_lines(text);
    let mut last: Option<usize> = None;

    for heading in find_headings(&lines, 0)
        .into_iter()
        .filter(|found| found.level == SECTION_LEVEL)
    {
        let line = lines.get(heading.index).map_or(1, |found| found.number);
        let order = NOTES_SECTIONS
            .iter()
            .position(|name| *name == heading.text)
            .ok_or_else(|| {
                Problem::new(
                    path,
                    format!("the notes have an unknown section {:?}", heading.text),
                )
                .with_location(line, Some(1))
                .with_help("Use only `## Scope`, `## Answers` and `## Learned`.")
            })?;

        if last.is_some_and(|previous| order <= previous) {
            return Err(Problem::new(
                path,
                format!("the section {:?} is out of order", heading.text),
            )
            .with_location(line, Some(1))
            .with_help(
                "Keep `## Scope`, `## Answers` and `## Learned` once each, in that order.",
            ));
        }

        last = Some(order);
    }

    Ok(())
}

/// Read `assets/notes.md` of the contract folder `directory`, or `None` when there is none.
#[inline]
pub fn read_notes(root: &Path, directory: &str) -> Result<Option<String>, Problem> {
    let file = build_asset_file(root, directory, NOTES_FILE);
    let notes = read_text(&file)?;

    if let Some(text) = notes.as_deref() {
        check_notes(&file.shown, text)?;
    }

    Ok(notes)
}

/// Write `assets/notes.md` of the contract folder `directory`, refusing notes that break its rules.
#[inline]
pub fn write_notes(root: &Path, directory: &str, text: &str) -> Result<(), Problem> {
    let file = build_asset_file(root, directory, NOTES_FILE);
    check_notes(&file.shown, text)?;
    write_text(&file, text)
}

fn replace_range_in(text: &str, range: Range<usize>, insert: &str) -> String {
    let mut edited = text.to_owned();
    edited.replace_range(range, insert);
    edited
}
