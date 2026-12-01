//! Record ids.

use uuid::Uuid;

const IMPORT_NAMESPACE: Uuid = Uuid::from_u128(0x6ba7_b810_9dad_11d1_80b4_00c0_4fd4_30c8);

/// The id of a record.
pub struct RecordId(Uuid);

impl RecordId {
    /// The id of a new record.
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }

    /// The id of the record that a delivery imports; a retry of the delivery yields the same id.
    pub fn from_delivery(key: &str) -> Self {
        Self(Uuid::new_v5(&IMPORT_NAMESPACE, key.as_bytes()))
    }
}
