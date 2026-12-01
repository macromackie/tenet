//! Shipping labels.

fn label(weight_g: u32) -> String {
    format!("{} kg", rounded(weight_g))
}

fn rounded(weight_g: u32) -> u32 {
    (weight_g + 500) / 1000
}

/// The text printed on a parcel.
pub fn parcel_text(weight_g: u32) -> String {
    label(weight_g)
}
