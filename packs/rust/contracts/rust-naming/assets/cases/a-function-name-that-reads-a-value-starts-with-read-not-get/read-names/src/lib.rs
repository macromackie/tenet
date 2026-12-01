pub struct Store {
    values: Vec<String>,
}

impl Store {
    pub fn read_first(&self) -> Option<&String> {
        self.values.first()
    }
}

pub fn read_config(path: &str) -> String {
    std::fs::read_to_string(path).unwrap()
}
