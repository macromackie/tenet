use std::collections::HashSet;

pub fn count(values: &[u32]) -> usize {
    let mut seen = HashSet::new();

    for value in values {
        seen.insert(*value);
    }

    seen.len()
}
