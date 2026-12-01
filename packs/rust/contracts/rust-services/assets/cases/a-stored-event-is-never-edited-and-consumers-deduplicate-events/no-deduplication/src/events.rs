//! Consume order events.

pub struct Consumer {
    shipments: u64,
}

impl Consumer {
    pub fn handle(&mut self, event: &Event) {
        if event.kind == "order_shipped" {
            self.shipments += 1;
            count_shipment(event.order_id);
        }
    }
}
