//! References to orders.

/// The tenant part of an id such as `acme:4411`.
pub fn tenant_of(order_id: &str) -> &str {
    order_id.split_once(':').map_or(order_id, |(tenant, _)| tenant)
}

pub fn same_tenant(left: &str, right: &str) -> bool {
    tenant_of(left) == tenant_of(right)
}
