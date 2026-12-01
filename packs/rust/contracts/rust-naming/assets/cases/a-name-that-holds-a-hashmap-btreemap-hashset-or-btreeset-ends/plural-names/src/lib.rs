use std::collections::{BTreeSet, HashMap, HashSet};

pub struct Shop {
    pub prices_by_sku: HashMap<String, u32>,
    pub visited_nodes: HashSet<u32>,
}

pub fn collect(values: &[String]) -> usize {
    let names = values.iter().cloned().collect::<BTreeSet<String>>();
    let sizes = BTreeSet::<usize>::new();

    names.len() + sizes.len()
}
