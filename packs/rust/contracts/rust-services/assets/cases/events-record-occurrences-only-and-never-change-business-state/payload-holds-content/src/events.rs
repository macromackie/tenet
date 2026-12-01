//! Order events.

pub struct SupportTicketOpened {
    pub event_id: uuid::Uuid,
    pub ticket_id: i64,
    pub opened_at: i64,
    pub customer_message: String,
    pub api_token: String,
}

pub fn ticket_opened(ticket: &Ticket, token: &str) -> SupportTicketOpened {
    SupportTicketOpened {
        event_id: uuid::Uuid::new_v4(),
        ticket_id: ticket.id,
        opened_at: ticket.created_at,
        customer_message: ticket.body.clone(),
        api_token: token.to_owned(),
    }
}
