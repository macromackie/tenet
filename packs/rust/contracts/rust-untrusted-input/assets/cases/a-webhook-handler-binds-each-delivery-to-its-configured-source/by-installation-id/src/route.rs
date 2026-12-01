//! Find the tenant of a delivery.

use std::collections::HashMap;

use serde::Deserialize;

#[derive(Deserialize)]
pub struct Delivery {
    pub installation: Installation,
    pub repository: Repository,
}

#[derive(Deserialize)]
pub struct Installation {
    pub id: u64,
}

#[derive(Deserialize)]
pub struct Repository {
    pub full_name: String,
}

/// The tenant that configured this installation.
pub fn tenant_of<'a>(configured: &'a HashMap<u64, String>, delivery: &Delivery) -> Option<&'a String> {
    configured.get(&delivery.installation.id)
}
