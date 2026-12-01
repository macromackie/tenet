use std::collections::BTreeMap;

pub fn build(rows: &[(u32, String)]) -> usize {
    let index = rows.iter().cloned().collect::<BTreeMap<_, _>>();

    index.len()
}
