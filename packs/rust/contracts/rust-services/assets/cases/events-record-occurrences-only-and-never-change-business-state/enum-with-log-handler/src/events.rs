//! Support events.

pub enum TicketEvent {
    Opened { id: uuid::Uuid, ticket_id: i64, at: i64 },
    Closed { id: uuid::Uuid, ticket_id: i64, at: i64 },
}

pub async fn handle(audit: &AuditLog, event: &TicketEvent) {
    match event {
        TicketEvent::Opened { ticket_id, at, .. } => audit.append(format!("ticket {ticket_id} opened at {at}")).await,
        TicketEvent::Closed { ticket_id, at, .. } => audit.append(format!("ticket {ticket_id} closed at {at}")).await,
    }
}
