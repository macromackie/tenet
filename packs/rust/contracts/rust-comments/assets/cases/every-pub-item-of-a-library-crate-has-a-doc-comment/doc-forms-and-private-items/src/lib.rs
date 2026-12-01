//! Shipping costs for orders.

pub mod rates;

pub mod zones {
    //! Shipping zones.

    #[doc = "The zone of a postal code."]
    pub fn zone(postal_code: u32) -> u32 {
        postal_code / 10_000
    }
}
