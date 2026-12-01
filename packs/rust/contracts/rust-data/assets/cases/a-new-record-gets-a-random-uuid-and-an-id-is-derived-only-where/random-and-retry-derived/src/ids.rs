//! Record ids.

use uuid::Uuid;

const IMPORT_NAMESPACE: Uuid = Uuid::from_u128(0x6ba7_b810_9dad_11d1_80b4_00c0_4fd4_30c8);

/// The id of a new order.
pub fn new_order_id() -> Uuid {
    Uuid::new_v4()
}

/// The id of the record that a delivery imports; a retry of the delivery yields the same id.
pub fn imported_id(delivery_key: &str) -> Uuid {
    Uuid::new_v5(&IMPORT_NAMESPACE, delivery_key.as_bytes())
}
