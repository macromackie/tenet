/// A count and its noun, such as `1 clause` or `3 clauses`. The plural adds `s`.
pub(crate) fn count(number: usize, noun: &str) -> String {
    if number == 1 {
        format!("1 {noun}")
    } else {
        format!("{number} {noun}s")
    }
}

/// The verb that agrees with a count: `one` for 1, else `many`.
pub(crate) const fn choose_form<'word>(
    number: usize,
    one: &'word str,
    many: &'word str,
) -> &'word str {
    if number == 1 { one } else { many }
}
