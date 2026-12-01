use core::mem::replace;

use tenet_contracts::{DecidedBy, Reason, Source, State};

use super::paint::Tone;
use crate::clean::clean_line;

/// One cent, in dollars.
const CENT_USD: f64 = 0.01_f64;

/// One hundred percent.
const HUNDRED_PERCENT: f64 = 100.0_f64;

/// The divisor that tells an odd count of quotes from an even one.
const PAIR: usize = 2;

/// Milliseconds in a second.
const SECOND_MS: u64 = 1_000;
/// Milliseconds in a tenth of a second.
const TENTH_MS: u64 = 100;
/// Seconds in a minute.
const MINUTE_S: u64 = 60;

/// How a clause was decided, in plain words.
pub(crate) const fn describe_decided_by(by: DecidedBy) -> &'static str {
    match by {
        DecidedBy::None => "nothing yet",
        DecidedBy::Reading => "reading",
        DecidedBy::Script => "script",
        DecidedBy::SecondReader => "reading, confirmed by a second reader",
    }
}

/// A dollar amount: `$0` when nothing was spent, three decimals below a cent, else two.
pub(crate) fn format_cost(usd: f64) -> String {
    if usd <= 0.0_f64 || !usd.is_finite() {
        "$0".to_owned()
    } else if usd < CENT_USD {
        format!("${usd:.3}")
    } else {
        format!("${usd:.2}")
    }
}

/// `1 clause` or `38 clauses`.
pub(crate) fn count(number: usize, one: &str, many: &str) -> String {
    format!("{number} {}", if number == 1 { one } else { many })
}

/// A run time: `820ms`, `1.2s` or `2m 05s`.
pub(crate) fn format_duration(ms: u64) -> String {
    let seconds = ms.checked_div(SECOND_MS).unwrap_or_default();

    if seconds == 0 {
        return format!("{ms}ms");
    }

    if seconds < MINUTE_S {
        let tenths = ms
            .checked_rem(SECOND_MS)
            .and_then(|rest| rest.checked_div(TENTH_MS));

        return format!("{seconds}.{}s", tenths.unwrap_or_default());
    }

    let minutes = seconds.checked_div(MINUTE_S).unwrap_or_default();
    let rest = seconds.checked_rem(MINUTE_S).unwrap_or_default();
    format!("{minutes}m {rest:02}s")
}

/// `text` padded with spaces to `width` characters.
pub(crate) fn fill_to_width(text: &str, width: usize) -> String {
    format!("{text:<width$}")
}

/// A share from 0 to 1 as a whole percent.
#[expect(
    clippy::float_arithmetic,
    reason = "A share is scaled to a percent for display, and the result is clamped."
)]
pub(crate) fn format_percent(share: f64) -> String {
    let scaled = (share * HUNDRED_PERCENT).clamp(0.0_f64, HUNDRED_PERCENT);
    format!("{scaled:.0}%")
}

/// An argument as a shell would need it typed.
pub(crate) fn quote_argument(value: &str) -> String {
    let plain = value
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || "_-./:@".contains(character));

    if plain && !value.is_empty() {
        value.to_owned()
    } else {
        format!("'{}'", value.replace('\'', "'\\''"))
    }
}

/// Why a clause is unverified, in plain words.
pub(crate) const fn describe_reason(reason: Reason) -> &'static str {
    match reason {
        Reason::BehaviorChanged => {
            "the behavior changed, and a question asks whether that was intended"
        },
        Reason::Budget => "the budget was spent, or what was left could not cover this clause",
        Reason::CheckError => {
            "a check ended with an error or hit a limit, or its keeper found it at fault"
        },
        Reason::Disagreement => "the keeper saw a violation that the second reader did not confirm",
        Reason::ExamFailed => "the keeper failed its exam on this clause",
        Reason::KeeperError => "the keeper could not finish",
        Reason::NoModel => "the clause needs reading, and no model key is set",
        Reason::NotExamined => "the clause has no exam yet",
        Reason::ReceiptStale => "the clause, a check or a case changed after the exam",
    }
}

/// Who wrote a clause, in plain words.
pub(crate) fn describe_source(source: &Source) -> String {
    match source {
        Source::Derived { from } => format!("derived from {}", clean_line(from)),
        Source::Observed {} => "observed in the code".to_owned(),
        Source::Pack {} => "shipped by a pack".to_owned(),
        Source::Stated { by, on } => {
            let by_part = by
                .as_deref()
                .map(|name| format!(" by {}", clean_line(name)));
            let on_part = on
                .as_deref()
                .map(|date| format!(" on {}", clean_line(date)));
            format!(
                "stated{}{}",
                by_part.unwrap_or_default(),
                on_part.unwrap_or_default()
            )
        },
    }
}

/// The color of a state.
pub(crate) const fn pick_state_tone(state: State) -> Tone {
    match state {
        State::Holds => Tone::Holds,
        State::Unverified => Tone::Unverified,
        State::Violated => Tone::Violated,
    }
}

/// A state as the header of a clause names it.
pub(crate) const fn describe_state(state: State) -> &'static str {
    match state {
        State::Holds => "holds",
        State::Unverified => "unverified",
        State::Violated => "violated",
    }
}

/// Text from outside, wrapped to `width` characters. A quoted phrase is never broken.
pub(crate) fn wrap(text: &str, width: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let mut current = String::new();

    for unit in split_quoted_units(&clean_line(text)) {
        let needed = current
            .chars()
            .count()
            .saturating_add(1)
            .saturating_add(unit.chars().count());

        if current.is_empty() {
            current = unit;
        } else if needed <= width {
            current.push(' ');
            current.push_str(&unit);
        } else {
            lines.push(replace(&mut current, unit));
        }
    }

    if !current.is_empty() {
        lines.push(current);
    }

    lines
}

/// The words of `text`, with each quoted phrase kept as one unit.
fn split_quoted_units(text: &str) -> Vec<String> {
    let mut units: Vec<String> = Vec::new();
    let mut is_open = false;

    for word in text.split_whitespace() {
        let quotes = word.matches('"').count();

        match units.last_mut() {
            Some(last) if is_open => {
                last.push(' ');
                last.push_str(word);
            },
            Some(_) | None => units.push(word.to_owned()),
        }

        if quotes.checked_rem(PAIR) == Some(1) {
            is_open = !is_open;
        }
    }

    units
}

#[cfg(test)]
mod tests;
