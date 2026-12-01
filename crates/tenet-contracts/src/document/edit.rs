use super::{
    frontmatter::{find_close, find_key_line},
    layout::{Layout, Splice, apply_splices, detect_newline},
    render::{render_clause, render_contract, render_governs},
};
use crate::{
    ContractChange,
    DraftClause,
    Problem,
    ReplaceClause,
    Source,
    parse_document,
    parse_source_line,
    render_source_line,
};

/// Apply one change to the `CONTRACT.md` at `path`, whose text is `text`, or `None` when the
/// file does not exist yet.
///
/// An edit changes only the bytes of the part it names, and the result is parsed again, so a
/// change that would break the document is refused with a located problem.
#[inline]
pub fn apply_change(
    path: &str,
    text: Option<&str>,
    change: &ContractChange,
) -> Result<String, Problem> {
    let edited = match (text, change) {
        (None, ContractChange::Create(create)) => render_contract(create),
        (Some(_), ContractChange::Create(_)) => {
            return Err(Problem::new(path, "the contract already exists".to_owned())
                .with_help("Edit the existing contract instead of creating it again."));
        },
        (None, _) => {
            return Err(Problem::new(path, "the contract does not exist".to_owned()));
        },
        (Some(current), ContractChange::AddClause(draft)) => add_clause(path, current, draft)?,
        (Some(current), ContractChange::DropClause(drop)) => drop_clause(path, current, &drop.id)?,
        (Some(current), ContractChange::ReplaceClause(replace)) => {
            replace_clause(path, current, replace)?
        },
        (Some(current), ContractChange::SetGoverns(set)) => {
            set_governs(path, current, &set.governs)?
        },
    };
    drop(parse_document(path, &edited)?);
    Ok(edited)
}

fn add_clause(path: &str, text: &str, draft: &DraftClause) -> Result<String, Problem> {
    check_source(path, &draft.source)?;
    let newline = detect_newline(text);
    let mut edited = text.to_owned();

    if !edited.is_empty() && !edited.ends_with('\n') {
        edited.push_str(newline);
    }

    let trailing_blank = edited.ends_with("\n\n") || edited.ends_with("\n\r\n");

    if !trailing_blank {
        edited.push_str(newline);
    }

    edited.push_str(&render_clause(draft, newline));
    Ok(edited)
}

fn check_source(path: &str, source: &Source) -> Result<(), Problem> {
    match source {
        Source::Stated {
            by: Some(_),
            on: None,
        }
        | Source::Stated {
            by: None,
            on: Some(_),
        } => {
            Err(Problem::new(
                path,
                "a stated source needs both `by` and `on`, or neither".to_owned(),
            ))
        },
        Source::Derived { .. } | Source::Observed {} | Source::Pack {} | Source::Stated { .. } => {
            Ok(())
        },
    }
}

fn drop_clause(path: &str, text: &str, id: &str) -> Result<String, Problem> {
    let layout = Layout::read(path, text)?;
    let (heading, end) = layout.find_section(path, id)?;
    let start = layout.find_line_start(heading);

    if end < layout.lines.len() {
        let range = start..layout.find_line_start(end);

        return Ok(apply_splices(
            text,
            vec![Splice {
                range,
                text: String::new(),
            }],
        ));
    }

    let kept = text.get(..start).unwrap_or_default().trim_end();
    Ok(format!("{kept}{}", layout.newline))
}

fn replace_clause(path: &str, text: &str, replace: &ReplaceClause) -> Result<String, Problem> {
    check_source(path, &replace.source)?;
    let layout = Layout::read(path, text)?;
    let (heading, end) = layout.find_section(path, &replace.id)?;
    let mut splices = vec![Splice {
        range: layout.find_text_range(heading),
        text: format!("## {}", replace.sentence),
    }];
    splices.extend(build_source_splice(&layout, heading, end, &replace.source));
    Ok(apply_splices(text, splices))
}

fn set_governs(path: &str, text: &str, globs: &[String]) -> Result<String, Problem> {
    let layout = Layout::read(path, text)?;

    if layout.document.governs == globs {
        return Ok(text.to_owned());
    }

    let close = find_close(&layout.lines).unwrap_or_default();
    let key = find_key_line(&layout.lines, close, "governs").saturating_sub(1);
    let value_end = (key.saturating_add(1)..close)
        .find(|index| {
            layout
                .lines
                .get(*index)
                .is_none_or(|line| !line.text.starts_with([' ', '\t', '-']))
        })
        .unwrap_or(close);
    let inline = layout
        .lines
        .get(key)
        .is_some_and(|line| line.text.trim_end() != "governs:");
    let item = layout.lines.get(key.saturating_add(1)).filter(|_| !inline);
    let indent = item.map(|line| {
        let width = line
            .text
            .len()
            .saturating_sub(line.text.trim_start_matches([' ', '\t', '-']).len());
        line.text.get(..width).unwrap_or("  - ").to_owned()
    });
    let range = layout.find_line_start(key)..layout.find_line_start(value_end);
    let rendered = render_governs(globs, indent.as_deref(), layout.newline);
    Ok(apply_splices(
        text,
        vec![Splice {
            range,
            text: rendered,
        }],
    ))
}

/// The splice that makes the source line of the clause at `heading` say `source`.
fn build_source_splice(
    layout: &Layout<'_>,
    heading: usize,
    end: usize,
    source: &Source,
) -> Option<Splice> {
    let newline = layout.newline;
    let after = heading.saturating_add(1);
    let first = (after..end).find(|index| {
        layout
            .lines
            .get(*index)
            .is_some_and(|line| !line.text.trim().is_empty())
    });
    let named = first.filter(|index| {
        layout
            .lines
            .get(*index)
            .and_then(|line| parse_source_line(line.text))
            .is_some()
    });

    match (named, render_source_line(source)) {
        (Some(index), Some(line)) => {
            Some(Splice {
                range: layout.find_text_range(index),
                text: line,
            })
        },
        (Some(index), None) => {
            let next = index.saturating_add(1);
            let blank = layout
                .lines
                .get(next)
                .is_some_and(|line| line.text.trim().is_empty());
            let stop = if blank { next.saturating_add(1) } else { next };
            Some(Splice {
                range: layout.find_line_start(index)..layout.find_line_start(stop),
                text: String::new(),
            })
        },
        (None, None) => None,
        (None, Some(line)) => {
            let target = first.or_else(|| (end < layout.lines.len()).then_some(end));
            Some(insert_source(layout, heading, target, &line, newline))
        },
    }
}

fn insert_source(
    layout: &Layout<'_>,
    heading: usize,
    first: Option<usize>,
    line: &str,
    newline: &str,
) -> Splice {
    let (at, text) = match first {
        Some(index) if index == heading.saturating_add(1) => {
            (
                layout.find_line_start(index),
                format!("{newline}{line}{newline}{newline}"),
            )
        },
        Some(index) => {
            (
                layout.find_line_start(index),
                format!("{line}{newline}{newline}"),
            )
        },
        None if layout.lines.len() == heading.saturating_add(1) => {
            let ending = if layout.text.ends_with('\n') {
                ""
            } else {
                newline
            };
            (
                layout.text.len(),
                format!("{ending}{newline}{line}{newline}"),
            )
        },
        None => (layout.text.len(), format!("{line}{newline}")),
    };
    Splice {
        range: at..at,
        text,
    }
}
