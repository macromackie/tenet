use core::{cmp::Reverse, ops::Range};

use super::{
    frontmatter::find_close,
    headings::{Heading, find_headings},
};
use crate::{
    Document,
    Problem,
    parse_document,
    vocabulary::{Line, split_lines},
};

/// A document split into lines, with its parsed form and its headings.
pub(crate) struct Layout<'text> {
    pub document: Document,
    pub headings: Vec<Heading<'text>>,
    pub lines: Vec<Line<'text>>,
    pub newline: &'static str,
    pub text: &'text str,
}

/// One replacement of a byte range.
pub(crate) struct Splice {
    pub range: Range<usize>,
    pub text: String,
}

impl<'text> Layout<'text> {
    pub(crate) fn find_line_start(&self, index: usize) -> usize {
        self.lines
            .get(index)
            .map_or(self.text.len(), |line| line.start)
    }

    /// The index of the clause heading with this id, and the index that ends its section.
    pub(crate) fn find_section(&self, path: &str, id: &str) -> Result<(usize, usize), Problem> {
        let line = self
            .document
            .clauses
            .iter()
            .find(|clause| clause.id == id)
            .map(|clause| clause.line)
            .ok_or_else(|| {
                Problem::new(
                    path,
                    format!("the contract has no clause with the id {id:?}"),
                )
            })?;
        let index = line.saturating_sub(1);
        let end = self
            .headings
            .iter()
            .find(|heading| heading.index > index)
            .map_or(self.lines.len(), |heading| heading.index);
        Ok((index, end))
    }

    /// The range of a line's text, without its line break.
    pub(crate) fn find_text_range(&self, index: usize) -> Range<usize> {
        self.lines
            .get(index)
            .map_or(self.text.len()..self.text.len(), |line| {
                line.start..line.start.saturating_add(line.text.len())
            })
    }

    pub(crate) fn read(path: &str, text: &'text str) -> Result<Self, Problem> {
        let document = parse_document(path, text)?;
        let lines = split_lines(text);
        let body = find_close(&lines).map_or(0, |close| close.saturating_add(1));
        let headings = find_headings(&lines, body);
        Ok(Self {
            document,
            headings,
            lines,
            newline: detect_newline(text),
            text,
        })
    }
}

pub(crate) fn apply_splices(text: &str, mut splices: Vec<Splice>) -> String {
    splices.sort_by_key(|splice| Reverse(splice.range.start));
    let mut edited = text.to_owned();

    for splice in splices {
        edited.replace_range(splice.range, &splice.text);
    }

    edited
}

pub(crate) fn detect_newline(text: &str) -> &'static str {
    if text
        .split_inclusive('\n')
        .next()
        .is_some_and(|line| line.ends_with("\r\n"))
    {
        "\r\n"
    } else {
        "\n"
    }
}
