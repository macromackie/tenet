use crate::Source;

/// The digits of the year of a `YYYY-MM-DD` date.
const YEAR_DIGITS: usize = 4;

/// The digits of the month or the day of a `YYYY-MM-DD` date.
const MONTH_OR_DAY_DIGITS: usize = 2;

/// The digits of the year, month and day of a `YYYY-MM-DD` date.
const DATE_PART_WIDTHS: [usize; 3] = [YEAR_DIGITS, MONTH_OR_DAY_DIGITS, MONTH_OR_DAY_DIGITS];

/// Read a clause's source line, or `None` when the line names no source.
///
/// The forms are `Stated by <who> on <YYYY-MM-DD>.`, `Pack.`, `Derived from <evidence>.` and
/// `Observed.`.
#[inline]
#[must_use]
pub fn parse_source_line(line: &str) -> Option<Source> {
    let text = line.trim().strip_suffix('.')?;

    match text {
        "Pack" => return Some(Source::Pack {}),
        "Observed" => return Some(Source::Observed {}),
        _ => {},
    }

    if let Some(from) = text.strip_prefix("Derived from ") {
        let evidence = from.trim();

        return (!evidence.is_empty()).then(|| {
            Source::Derived {
                from: evidence.to_owned(),
            }
        });
    }

    let (by, on) = text.strip_prefix("Stated by ")?.rsplit_once(" on ")?;
    (!by.trim().is_empty() && is_date(on)).then(|| {
        Source::Stated {
            by: Some(by.trim().to_owned()),
            on: Some(on.to_owned()),
        }
    })
}

/// The source line of a clause, or `None` for a stated clause with no author or date.
///
/// A stated source with only one of `by` and `on` has no line either.
#[inline]
#[must_use]
pub fn render_source_line(source: &Source) -> Option<String> {
    match source {
        Source::Derived { from } => Some(format!("Derived from {from}.")),
        Source::Observed {} => Some("Observed.".to_owned()),
        Source::Pack {} => Some("Pack.".to_owned()),
        Source::Stated {
            by: Some(by),
            on: Some(on),
        } => Some(format!("Stated by {by} on {on}.")),
        Source::Stated { .. } => None,
    }
}

/// Tell whether `text` is a date written `YYYY-MM-DD`.
fn is_date(text: &str) -> bool {
    let parts: Vec<&str> = text.split('-').collect();
    let widths: Vec<usize> = parts.iter().map(|part| part.len()).collect();
    widths == DATE_PART_WIDTHS
        && parts
            .iter()
            .all(|part| part.bytes().all(|byte| byte.is_ascii_digit()))
}
