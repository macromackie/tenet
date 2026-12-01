use alloc::collections::BTreeSet;

use super::{
    frontmatter::read_frontmatter,
    headings::{Heading, find_headings},
};
use crate::{
    Clause,
    Kind,
    Problem,
    Source,
    derive_clause_id,
    parse_source_line,
    vocabulary::{Line, slice_lines, split_lines},
};

/// The column where a clause sentence starts, after `## `.
const SENTENCE_COLUMN: usize = 4;

/// The largest `CONTRACT.md`, in bytes.
pub const DOCUMENT_BYTES: usize = 0x1_0000;

/// The longest clause sentence, in characters.
pub const SENTENCE_CHARACTERS: usize = 200;

/// A parsed `CONTRACT.md`: its frontmatter, title, introduction and clauses in document order.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Document {
    pub clauses: Vec<Clause>,
    pub description: String,
    pub governs: Vec<String>,
    pub intro: String,
    pub kind: Option<Kind>,
    pub name: String,
    pub pack: Option<String>,
    pub title: String,
}

/// Parse a `CONTRACT.md` read from `path`, which ends `<name>/CONTRACT.md`.
///
/// The folder name in `path` is the name the frontmatter must have. A malformed document gives
/// one located problem and never a panic.
#[inline]
pub fn parse_document(path: &str, text: &str) -> Result<Document, Problem> {
    if text.len() > DOCUMENT_BYTES {
        return Err(Problem::new(
            path,
            "the document is larger than 64 KiB".to_owned(),
        ));
    }

    let lines = split_lines(text);

    if let Some(line) = lines.iter().find(|line| is_conflict_marker(line.text)) {
        return Err(
            Problem::new(path, "the document has a git conflict marker".to_owned())
                .with_location(line.number, Some(1))
                .with_help("Resolve the merge conflict, then run the command again."),
        );
    }

    let folder = path.rsplit('/').nth(1).filter(|folder| !folder.is_empty());
    let (frontmatter, body) = read_frontmatter(path, text, &lines, folder)?;
    let headings = find_headings(&lines, body);
    let (title, intro_end) = read_title(path, &lines, body, &headings)?;
    let intro = slice_lines(text, &lines, title.index.saturating_add(1), intro_end)
        .trim()
        .to_owned();
    let clauses = read_clauses(path, text, &lines, &headings)?;
    Ok(Document {
        clauses,
        description: frontmatter.description,
        governs: frontmatter.governs,
        intro,
        kind: frontmatter.kind,
        name: frontmatter.name,
        pack: frontmatter.pack,
        title: title.text.to_owned(),
    })
}

fn is_conflict_marker(text: &str) -> bool {
    ["<<<<<<<", ">>>>>>>"].iter().any(|marker| {
        text == *marker
            || text
                .strip_prefix(marker)
                .is_some_and(|rest| rest.starts_with(' '))
    })
}

/// The title heading and the index of the line that ends the introduction.
fn read_title<'text>(
    path: &str,
    lines: &[Line<'_>],
    body: usize,
    headings: &[Heading<'text>],
) -> Result<(Heading<'text>, usize), Problem> {
    let first_heading = headings
        .first()
        .map_or(lines.len(), |heading| heading.index);

    if let Some(line) = lines
        .iter()
        .take(first_heading)
        .skip(body)
        .find(|line| !line.text.trim().is_empty())
    {
        return Err(Problem::new(path, "text comes before the title".to_owned())
            .with_location(line.number, Some(1))
            .with_help("Start the body with one first-level heading, the title."));
    }

    let Some(title) = headings
        .first()
        .filter(|heading| heading.level == 1 && !heading.text.is_empty())
    else {
        let line = headings.first().map_or(body, |heading| heading.index);

        return Err(
            Problem::new(path, "the document has no first-level title".to_owned())
                .with_location(find_line_number(lines, line), Some(1))
                .with_help("Add a title such as `# Refunds` after the frontmatter."),
        );
    };

    if let Some(second) = headings.iter().skip(1).find(|heading| heading.level == 1) {
        return Err(Problem::new(
            path,
            "the document has a second first-level heading".to_owned(),
        )
        .with_location(find_line_number(lines, second.index), Some(1))
        .with_help("Keep one title; make other headings `##` clauses or `###` prose."));
    }

    let intro_end = headings.get(1).map_or(lines.len(), |heading| heading.index);
    Ok((*title, intro_end))
}

fn read_clauses(
    path: &str,
    text: &str,
    lines: &[Line<'_>],
    headings: &[Heading<'_>],
) -> Result<Vec<Clause>, Problem> {
    let mut clauses: Vec<Clause> = Vec::new();
    let mut ids = BTreeSet::new();

    for (position, heading) in headings.iter().enumerate().skip(1) {
        let end = headings
            .get(position.saturating_add(1))
            .map_or(lines.len(), |next| next.index);
        let clause = read_clause(path, text, lines, *heading, end)?;

        if !ids.insert(clause.id.clone()) {
            return Err(
                Problem::new(path, format!("two clauses have the id {:?}", clause.id))
                    .with_location(clause.line, Some(1))
                    .with_help("Reword one of the two sentences so their ids differ."),
            );
        }

        clauses.push(clause);
    }

    Ok(clauses)
}

fn read_clause(
    path: &str,
    text: &str,
    lines: &[Line<'_>],
    heading: Heading<'_>,
    end: usize,
) -> Result<Clause, Problem> {
    let line = find_line_number(lines, heading.index);
    let sentence = heading.text;
    check_sentence(sentence).map_err(|message| {
        Problem::new(path, message)
            .with_location(line, Some(SENTENCE_COLUMN))
            .with_help("Write the clause as one plain sentence of at most 200 characters.")
    })?;
    let after = heading.index.saturating_add(1);
    let first = (after..end).find(|index| {
        lines
            .get(*index)
            .is_some_and(|candidate| !candidate.text.trim().is_empty())
    });
    let named = first.and_then(|index| {
        let candidate = lines.get(index)?;
        parse_source_line(candidate.text).map(|source| (index, source))
    });
    let (prose_start, source) = match named {
        Some((index, source)) => (index.saturating_add(1), source),
        None => (after, Source::Stated { by: None, on: None }),
    };
    Ok(Clause {
        id: derive_clause_id(sentence),
        line,
        prose: slice_lines(text, lines, prose_start, end).trim().to_owned(),
        sentence: sentence.to_owned(),
        source,
    })
}

/// Check a clause sentence: plain text, at most 200 characters, ending with a full stop.
pub(crate) fn check_sentence(sentence: &str) -> Result<(), String> {
    if sentence.chars().count() > SENTENCE_CHARACTERS {
        return Err("the clause sentence is longer than 200 characters".to_owned());
    }

    if sentence.contains(['\n', '\r']) {
        return Err("the clause sentence is more than one line".to_owned());
    }

    if !sentence.ends_with('.') {
        return Err(format!(
            "the clause sentence {sentence:?} does not end with a full stop"
        ));
    }

    if derive_clause_id(sentence).is_empty() {
        return Err(format!(
            "the clause sentence {sentence:?} has no letter or digit"
        ));
    }

    Ok(())
}

fn find_line_number(lines: &[Line<'_>], index: usize) -> usize {
    lines
        .get(index)
        .map_or_else(|| lines.len().max(1), |line| line.number)
}
