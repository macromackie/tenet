//! Today's date and the person's git name, which sign an answer or a stated clause.

#[cfg(test)]
mod tests;

use std::{
    path::Path,
    process::{Command, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};

/// Seconds in one day.
const DAY_SECONDS: u64 = 86_400;

/// The name in the person's git configuration, read in `start`. `None` when git is missing or
/// no name is set.
pub(crate) fn read_git_name(start: &Path) -> Option<String> {
    let output = Command::new("git")
        .args(["config", "user.name"])
        .current_dir(start)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let name = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    (output.status.success() && !name.is_empty()).then_some(name)
}

/// The UTC date of `now` as `YYYY-MM-DD`.
pub(crate) fn format_date(now: SystemTime) -> String {
    let days = now.duration_since(UNIX_EPOCH).map_or(0, |since| {
        since.as_secs().checked_div(DAY_SECONDS).unwrap_or(0)
    });
    let (year, month, day) = convert_days_to_civil(days);
    format!("{year:04}-{month:02}-{day:02}")
}

/// Days from 0000-03-01, where the algorithm's years start, to 1970-01-01.
const EPOCH_SHIFT_DAYS: u64 = 719_468;

/// Days in a 400-year era of the Gregorian calendar.
const ERA_DAYS: u64 = 146_097;

/// Years in a Gregorian era.
const ERA_YEARS: u64 = 400;

/// Days in four years without a leap day.
const FOUR_YEARS_DAYS: u64 = 1_460;

/// Days in a century that ends without a leap day.
const CENTURY_DAYS: u64 = 36_524;

/// Days in an era but its last.
const ERA_LAST_DAY: u64 = 146_096;

/// Days in a year without a leap day.
const YEAR_DAYS: u64 = 365;

/// Years between leap years.
const LEAP_YEARS: u64 = 4;

/// Years in a century.
const CENTURY_YEARS: u64 = 100;

/// Days in the five months from March to July, which repeat their lengths in the year.
const FIVE_MONTHS_DAYS: u64 = 153;

/// Months in that five-month cycle.
const FIVE_MONTHS: u64 = 5;

/// The offset that rounds a day of the year to its month in the five-month cycle.
const MONTH_ROUNDING: u64 = 2;

/// Months from March, the algorithm's first month, to January.
const MARCH_TO_JANUARY: u64 = 10;

/// Months from January back to March.
const JANUARY_TO_MARCH: u64 = 3;

/// February, the last month the algorithm counts in the year before.
const FEBRUARY: u64 = 2;

/// The proleptic Gregorian date `days` after 1970-01-01, by Howard Hinnant's `civil_from_days`.
#[expect(
    clippy::arithmetic_side_effects,
    clippy::integer_division,
    clippy::integer_division_remainder_used,
    reason = "Every step stays far inside u64 for any date a clock gives, and the divisions are \
              the algorithm's whole-number eras, years and months."
)]
const fn convert_days_to_civil(days: u64) -> (u64, u64, u64) {
    let shifted = days + EPOCH_SHIFT_DAYS;
    let era = shifted / ERA_DAYS;
    let day_of_era = shifted - era * ERA_DAYS;
    let year_of_era = (day_of_era - day_of_era / FOUR_YEARS_DAYS + day_of_era / CENTURY_DAYS
        - day_of_era / ERA_LAST_DAY)
        / YEAR_DAYS;
    let day_of_year = day_of_era
        - (YEAR_DAYS * year_of_era + year_of_era / LEAP_YEARS - year_of_era / CENTURY_YEARS);
    let shifted_month = (FIVE_MONTHS * day_of_year + MONTH_ROUNDING) / FIVE_MONTHS_DAYS;
    let day = day_of_year - (FIVE_MONTHS_DAYS * shifted_month + MONTH_ROUNDING) / FIVE_MONTHS + 1;
    let month = if shifted_month < MARCH_TO_JANUARY {
        shifted_month + JANUARY_TO_MARCH
    } else {
        shifted_month - (MARCH_TO_JANUARY - 1)
    };
    let year = year_of_era + era * ERA_YEARS + if month <= FEBRUARY { 1 } else { 0 };
    (year, month, day)
}
