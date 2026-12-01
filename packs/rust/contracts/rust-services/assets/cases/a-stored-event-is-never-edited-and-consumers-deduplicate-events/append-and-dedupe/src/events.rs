//! Store and consume order events.

use sqlx::PgPool;
use std::collections::HashSet;
use uuid::Uuid;

pub async fn record(pool: &PgPool, event: &Event) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO events (id, kind, order_id, at) VALUES ($1, $2, $3, $4)").bind(event.id).bind(&event.kind).bind(event.order_id).bind(event.at).execute(pool).await?;

    Ok(())
}

pub struct Consumer {
    seen: HashSet<Uuid>,
}

impl Consumer {
    pub fn handle(&mut self, event: &Event) {
        if !self.seen.insert(event.id) {
            return;
        }

        count_shipment(event.order_id);
    }
}
