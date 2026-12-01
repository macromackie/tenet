//! Parcel weights.

/// A weight in grams.
pub struct ParcelWeight(pub u32);

/// The weights of a shipment in order.
pub struct WeightRun {
    weights: Vec<ParcelWeight>,
}

impl Iterator for WeightRun {
    type Item = ParcelWeight;

    fn next(&mut self) -> Option<Self::Item> {
        self.weights.pop()
    }
}

/// The heaviest parcel.
pub fn heaviest(weights: &[ParcelWeight]) -> Option<u32> {
    weights.iter().map(|weight| weight.0).max()
}
