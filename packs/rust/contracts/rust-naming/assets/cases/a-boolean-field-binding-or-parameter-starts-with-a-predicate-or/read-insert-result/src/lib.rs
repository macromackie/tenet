use std::collections::BTreeSet;

pub fn add_name(names: &mut BTreeSet<String>, name: &str) -> usize {
    let added: bool = names.insert(name.to_owned());
    usize::from(added)
}
