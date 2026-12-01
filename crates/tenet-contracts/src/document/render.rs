use crate::{CreateContract, DraftClause, Kind, render_source_line};

/// The characters besides a letter or digit that may open a plain YAML scalar.
const PLAIN_OPENERS: [char; 5] = ['_', '.', '/', '(', '$'];

/// The bytes besides a digit that a YAML number may hold.
const NUMBER_MARKS: &[u8; 3] = b".-+";

/// Render a new contract in canonical form, with one blank line around headings.
#[inline]
#[must_use]
pub fn render_contract(create: &CreateContract) -> String {
    let kind = create
        .kind
        .map(|kind| format!("kind: {}\n", render_kind(kind)))
        .unwrap_or_default();
    let intro = create
        .intro
        .as_deref()
        .map(str::trim)
        .filter(|intro| !intro.is_empty())
        .map(|intro| format!("\n{intro}\n"))
        .unwrap_or_default();
    let clauses: Vec<String> = create
        .clauses
        .iter()
        .map(|clause| format!("\n{}", render_clause(clause, "\n")))
        .collect();
    format!(
        "---\nname: {}\ndescription: {}\n{}{kind}---\n\n# {}\n{intro}{}",
        create.name,
        render_yaml_scalar(&create.description),
        render_governs(&create.governs, None, "\n"),
        create.title,
        clauses.concat(),
    )
}

const fn render_kind(kind: Kind) -> &'static str {
    match kind {
        Kind::Boundary => "boundary",
        Kind::Function => "function",
        Kind::Machine => "machine",
        Kind::Package => "package",
    }
}

pub(crate) fn render_clause(clause: &DraftClause, newline: &str) -> String {
    let source = render_source_line(&clause.source)
        .map(|line| format!("{newline}{line}{newline}"))
        .unwrap_or_default();
    let prose = clause
        .prose
        .as_deref()
        .map(str::trim)
        .filter(|prose| !prose.is_empty())
        .map(|prose| format!("{newline}{prose}{newline}"))
        .unwrap_or_default();
    format!("## {}{newline}{source}{prose}", clause.sentence)
}

/// The `governs` key and value. `indent` is the list item prefix to keep, if the key was a list.
pub(crate) fn render_governs(globs: &[String], indent: Option<&str>, newline: &str) -> String {
    if let ([glob], None) = (globs, indent) {
        return format!("governs: {}{newline}", render_yaml_scalar(glob));
    }

    let prefix = indent.unwrap_or("  - ");
    let items: Vec<String> = globs
        .iter()
        .map(|glob| format!("{prefix}{}{newline}", render_yaml_scalar(glob)))
        .collect();
    format!("governs:{newline}{}", items.concat())
}

/// A YAML scalar for `value`: plain when that reads back as the same string, else double-quoted.
fn render_yaml_scalar(value: &str) -> String {
    let reserved = ["true", "false", "null", "yes", "no", "on", "off", "~"];
    let first = value.chars().next();
    let plain = first
        .is_some_and(|character| character.is_alphanumeric() || PLAIN_OPENERS.contains(&character))
        && !value.contains(": ")
        && !value.contains(" #")
        && !value.ends_with([':', ' '])
        && !value.chars().any(char::is_control)
        && !reserved.contains(&value.to_lowercase().as_str())
        && !value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || NUMBER_MARKS.contains(&byte));

    if plain {
        value.to_owned()
    } else {
        serde_json::to_string(value).unwrap_or_default()
    }
}
