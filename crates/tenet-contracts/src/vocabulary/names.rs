/// The longest contract name, in characters.
pub const NAME_CHARACTERS: usize = 64;

/// Tell whether `name` is lower-case kebab, `[a-z0-9]+(-[a-z0-9]+)*`, of at most 64 characters.
#[inline]
#[must_use]
pub fn is_name(name: &str) -> bool {
    name.len() <= NAME_CHARACTERS
        && name.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

pub(crate) fn is_pack(value: &str) -> bool {
    value.split_once('@').is_some_and(|(name, version)| {
        is_name(name)
            && !version.is_empty()
            && version
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'.')
    })
}
