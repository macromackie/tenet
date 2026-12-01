/// The longest clause id, in characters.
pub const CLAUSE_ID_CHARACTERS: usize = 64;

/// The clause id of a sentence: lower-cased, each run of characters outside `[a-z0-9]` replaced
/// by one `-`, trimmed of `-`, and cut to at most 64 characters at a `-` boundary.
///
/// A longer slug is cut at the last `-` in its first 65 characters, or to 64 characters when
/// there is none.
#[inline]
#[must_use]
pub fn derive_clause_id(sentence: &str) -> String {
    let mut slug = String::with_capacity(sentence.len());
    let mut has_gap = false;

    for character in sentence.to_lowercase().chars() {
        if character.is_ascii_lowercase() || character.is_ascii_digit() {
            if has_gap && !slug.is_empty() {
                slug.push('-');
            }

            has_gap = false;
            slug.push(character);
        } else {
            has_gap = true;
        }
    }

    truncate_slug(slug)
}

/// Cut an ASCII slug to [`CLAUSE_ID_CHARACTERS`] at a `-` boundary.
fn truncate_slug(slug: String) -> String {
    if slug.len() <= CLAUSE_ID_CHARACTERS {
        return slug;
    }

    let head = slug.get(..=CLAUSE_ID_CHARACTERS).unwrap_or_default();
    let end = head.rfind('-').unwrap_or(CLAUSE_ID_CHARACTERS);
    slug.get(..end).unwrap_or_default().to_owned()
}
