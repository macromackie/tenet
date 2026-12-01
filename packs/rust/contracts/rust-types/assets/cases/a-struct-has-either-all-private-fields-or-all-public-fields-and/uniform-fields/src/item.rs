//! Cart items.

/// A line as the client sends it.
pub struct LineRequest {
    pub quantity: u32,
    pub sku: String,
}

/// A line with a positive quantity.
pub struct Line {
    quantity: u32,
    sku: String,
}

impl Line {
    /// The line, or `None` when the quantity is zero.
    pub fn new(request: LineRequest) -> Option<Self> {
        (request.quantity > 0).then_some(Self { quantity: request.quantity, sku: request.sku })
    }

    /// The quantity.
    pub const fn quantity(&self) -> u32 {
        self.quantity
    }
}
