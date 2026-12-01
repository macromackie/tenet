//! Find the tenant of a delivery.

use serde::Deserialize;

#[derive(Deserialize)]
pub struct Delivery {
    pub sender: Sender,
}

#[derive(Deserialize)]
pub struct Sender {
    pub id: u64,
    pub email: String,
}

pub struct Tenant {
    pub name: String,
    pub owner_email: String,
}

/// The tenant whose owner sent this delivery.
pub fn tenant_of<'a>(tenants: &'a [Tenant], delivery: &Delivery) -> Option<&'a Tenant> {
    tenants.iter().find(|tenant| tenant.owner_email == delivery.sender.email)
}
