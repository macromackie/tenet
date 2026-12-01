pub struct Queue {
    items: Vec<u32>,
}

impl Queue {
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn has_items(&self) -> bool {
        !self.items.is_empty()
    }

    pub fn can_pop(&self) -> bool {
        self.has_items()
    }

    pub fn should_stop(&self, limit: usize) -> bool {
        self.items.len() > limit
    }
}
