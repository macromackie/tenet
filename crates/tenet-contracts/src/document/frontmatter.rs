use serde::Deserialize;

use crate::{
    Governs,
    Kind,
    Problem,
    vocabulary::{Line, OneOrMany, is_name, is_pack, slice_lines},
};

/// The longest contract description, in characters.
pub const DESCRIPTION_CHARACTERS: usize = 1024;

/// The frontmatter keys of a `CONTRACT.md`, checked.
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct Frontmatter {
    pub description: String,
    pub governs: Vec<String>,
    pub kind: Option<Kind>,
    pub name: String,
    pub pack: Option<String>,
}

/// The frontmatter as it is written.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawFrontmatter {
    description: String,
    governs: OneOrMany,
    #[serde(default)]
    kind: Option<Kind>,
    name: String,
    #[serde(default)]
    pack: Option<String>,
}

/// The index of the line that closes the frontmatter, which opens on the first line.
pub(crate) fn find_close(lines: &[Line<'_>]) -> Option<usize> {
    let first = lines.first()?;

    if first.text.trim_end() != "---" {
        return None;
    }

    (1..lines.len()).find(|index| {
        lines
            .get(*index)
            .is_some_and(|line| line.text.trim_end() == "---")
    })
}

/// The 1-based line of the frontmatter key `key`, or line 1 when it is not written.
pub(crate) fn find_key_line(lines: &[Line<'_>], close: usize, key: &str) -> usize {
    lines
        .iter()
        .take(close)
        .skip(1)
        .find(|line| {
            line.text
                .strip_prefix(key)
                .is_some_and(|rest| rest.starts_with(':'))
        })
        .map_or(1, |line| line.number)
}

/// Read and check the frontmatter that `lines` open with. `folder` is the contract's folder
/// name, which `name` must equal.
pub(crate) fn read_frontmatter(
    path: &str,
    text: &str,
    lines: &[Line<'_>],
    folder: Option<&str>,
) -> Result<(Frontmatter, usize), Problem> {
    let close = find_close(lines).ok_or_else(|| {
        Problem::new(
            path,
            "the document does not open with `---` frontmatter".to_owned(),
        )
        .with_location(1, None)
        .with_help("Start the file with `---`, the keys name, description and governs, and `---`.")
    })?;
    let yaml = slice_lines(text, lines, 1, close);
    let options = serde_saphyr::options! { no_schema: true, strict_booleans: true };
    let raw: RawFrontmatter = serde_saphyr::from_str_with_options(yaml, options)
        .map_err(|error| convert_yaml_error(path, &error))?;
    let at = |key: &str| find_key_line(lines, close, key);
    let frontmatter = check(path, raw, folder, &at)?;
    Ok((frontmatter, close.saturating_add(1)))
}

fn check(
    path: &str,
    raw: RawFrontmatter,
    folder: Option<&str>,
    at: &dyn Fn(&str) -> usize,
) -> Result<Frontmatter, Problem> {
    let refuse =
        |key: &str, message: String| Problem::new(path, message).with_location(at(key), None);

    if !is_name(&raw.name) {
        return Err(refuse(
            "name",
            format!(
                "the name {:?} is not lower-case kebab of at most 64 characters",
                raw.name
            ),
        ));
    }

    if let Some(expected) = folder.filter(|expected| *expected != raw.name) {
        return Err(refuse(
            "name",
            format!(
                "the name {:?} differs from the folder name {expected:?}",
                raw.name
            ),
        )
        .with_help("Make `name` equal to the name of the contract's folder."));
    }

    check_description(&raw.description).map_err(|message| refuse("description", message))?;
    let pack = raw.pack;

    if let Some(value) = pack.as_deref().filter(|value| !is_pack(value)) {
        return Err(refuse(
            "pack",
            format!("the pack {value:?} is not written `<pack>@<version>`"),
        ));
    }

    let governs = raw.governs.0;
    drop(Governs::new(&governs).map_err(|error| refuse("governs", error.to_string()))?);
    Ok(Frontmatter {
        description: raw.description,
        governs,
        kind: raw.kind,
        name: raw.name,
        pack,
    })
}

fn check_description(description: &str) -> Result<(), String> {
    if description.trim().is_empty() {
        return Err("the description is empty".to_owned());
    }

    if description.contains('\n') {
        return Err("the description is more than one line".to_owned());
    }

    if description.chars().count() > DESCRIPTION_CHARACTERS {
        return Err("the description is longer than 1024 characters".to_owned());
    }

    Ok(())
}

fn convert_yaml_error(path: &str, error: &serde_saphyr::Error) -> Problem {
    let text = error.without_snippet().to_string();
    let reason = text
        .rsplit_once(" at line ")
        .map_or(text.as_str(), |(reason, _)| reason);
    let problem = Problem::new(path, format!("the frontmatter is not valid YAML: {reason}"));

    if reason.starts_with("missing field") {
        return problem.with_location(1, None);
    }

    match error.location() {
        Some(location) => {
            let line = usize::try_from(location.line()).map_or(1, |line| line.saturating_add(1));
            let column = usize::try_from(location.column()).ok();
            problem
                .with_location(line, column)
                .with_help("Quote a value that holds `: ` or starts with `*`, `!` or `&`.")
        },
        None => problem.with_location(1, None),
    }
}
