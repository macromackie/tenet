//! An in-memory shop.

use std::collections::HashMap;

/// A shop with stock per product.
pub struct Shop {
    stock: HashMap<String, u32>,
    orders: Vec<(String, u32)>,
}

impl Shop {
    /// Start a shop with `stock` units of `sku`.
    pub fn start(sku: &str, stock: u32) -> Self {
        Self { stock: HashMap::from([(sku.to_owned(), stock)]), orders: Vec::new() }
    }

    /// Place an order and return its number.
    pub fn place_order(&mut self, sku: &str, quantity: u32) -> Result<usize, String> {
        let available = self.stock.get_mut(sku).ok_or("unknown product")?;
        *available = available.checked_sub(quantity).ok_or("out of stock")?;
        self.orders.push((sku.to_owned(), quantity));
        Ok(self.orders.len() - 1)
    }

    /// Refund an order and put its units back.
    pub fn refund(&mut self, order: usize) {
        let (sku, quantity) = self.orders[order].clone();
        *self.stock.get_mut(&sku).unwrap() += quantity;
    }

    /// The units in stock.
    pub fn stock(&self, sku: &str) -> u32 {
        self.stock[sku]
    }

    /// Stop the shop.
    pub fn stop(self) {}
}
