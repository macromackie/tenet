use std::collections::BTreeSet;

pub fn add_name(names: &mut BTreeSet<String>, name: &str) {
    let _added: bool = names.insert(name.to_owned());
}
