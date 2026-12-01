pub struct Store {
    values: Vec<String>,
}

impl Store {
    pub fn load_table(&self) -> usize {
        self.values.len()
    }
}
