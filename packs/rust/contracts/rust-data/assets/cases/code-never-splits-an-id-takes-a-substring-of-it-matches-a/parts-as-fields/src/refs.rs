//! References to orders.

use uuid::Uuid;

pub struct OrderRef {
    pub tenant_id: Uuid,
    pub order_id: Uuid,
}

pub fn same_tenant(left: &OrderRef, right: &OrderRef) -> bool {
    left.tenant_id == right.tenant_id
}
