//! A basket of any item.

/// A basket of items.
pub struct Basket<T> {
    items: Vec<T>,
}

impl<T> Basket<T> {
    /// An empty basket.
    pub const fn new() -> Self {
        Self { items: Vec::new() }
    }
}

impl<T: Clone> Basket<T> {
    /// A copy of the first item.
    pub fn first(&self) -> Option<T> {
        self.items.first().cloned()
    }
}
