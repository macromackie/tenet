use std::sync::{Arc, Mutex};

pub struct Registry {
    pub scores_by_player: std::collections::HashMap<u32, u32>,
    pub sessions: Arc<Mutex<std::collections::BTreeMap<u32, String>>>,
}

pub fn count(registry: &Registry, ids: &[u32]) -> usize {
    let item_list: Vec<u32> = ids.to_vec();
    let unique_ids: std::collections::HashSet<u32> = ids.iter().copied().collect();

    item_list.len() + unique_ids.len() + registry.scores_by_player.len()
}
