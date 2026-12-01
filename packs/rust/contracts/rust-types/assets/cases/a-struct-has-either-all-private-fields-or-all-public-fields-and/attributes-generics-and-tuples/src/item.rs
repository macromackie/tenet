//! Cart items.

use std::collections::HashMap;

/// A line as the client sends it.
#[derive(Debug)]
pub struct LineRequest<T>
where
    T: Clone,
{
    #[doc = "How many."]
    pub quantity: u32,
    pub options: HashMap<String, Vec<T>>,
    pub sku: String,
}

/// A line with a positive quantity.
pub struct Line(u32, String);

/// A marker with no fields.
pub struct Empty;
