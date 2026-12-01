//! Record ids.

use uuid::Uuid;

const PROJECT_NAMESPACE: Uuid = Uuid::from_u128(0x6ba7_b811_9dad_11d1_80b4_00c0_4fd4_30c8);

/// The id of a new project.
pub fn new_project_id(name: &str) -> Uuid {
    Uuid::new_v5(&PROJECT_NAMESPACE, name.as_bytes())
}
