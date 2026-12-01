//! References to orders.

use uuid::Uuid;

pub struct OrderRef {
    pub tenant_id: Uuid,
    pub order_id: Uuid,
}

pub fn is_same_order(left: &OrderRef, right: &OrderRef) -> bool {
    (left.tenant_id, left.order_id) == (right.tenant_id, right.order_id)
}

pub fn label(reference: &OrderRef) -> String {
    format!("{}/{}", reference.tenant_id, reference.order_id.simple())
}

/// The address a server listens on, such as `0.0.0.0:8080`.
pub fn split_address(address: &str) -> Option<(&str, u16)> {
    let (host, port) = address.split_once(':')?;

    Some((host, port.parse().ok()?))
}
