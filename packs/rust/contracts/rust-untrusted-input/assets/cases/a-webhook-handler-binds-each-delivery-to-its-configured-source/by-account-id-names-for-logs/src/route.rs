//! Find the tenant of a delivery.

use std::collections::HashMap;

use serde::Deserialize;

#[derive(Deserialize)]
pub struct Delivery {
    pub account: Account,
}

#[derive(Deserialize)]
pub struct Account {
    pub id: u64,
    pub login: String,
}

pub struct Tenant {
    pub name: String,
    pub account_id: u64,
}

/// The tenant of the delivery's account, found through ids built from configuration.
pub fn tenant_of<'a>(tenants: &'a [Tenant], delivery: &Delivery) -> Option<&'a Tenant> {
    let by_account: HashMap<u64, &Tenant> = tenants.iter().map(|tenant| (tenant.account_id, tenant)).collect();
    let found = by_account.get(&delivery.account.id).copied();

    println!("delivery from {}: {}", delivery.account.login, found.map_or("unknown", |tenant| tenant.name.as_str()));

    found
}
