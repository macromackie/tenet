//! Orders. A list is read with `SELECT` and the first column is the id.

mod store;

pub fn describe_empty() -> &'static str {
    "Select an item from the list"
}

pub fn describe_gone() -> &'static str {
    "Delete from the list to hide an order"
}

pub async fn total(pool: &sqlx::PgPool, id: uuid::Uuid) -> i64 {
    store::queries::total(pool, id).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    #[test]
    fn statement_text_in_a_test() {
        assert!("SELECT 1 FROM orders".starts_with("SELECT"));
    }
}
