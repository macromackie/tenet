pub struct Order {
    amounts: Vec<u32>,
}

impl Order {
    pub fn total(&self) -> u32 {
        self.amounts.iter().sum()
    }
}
