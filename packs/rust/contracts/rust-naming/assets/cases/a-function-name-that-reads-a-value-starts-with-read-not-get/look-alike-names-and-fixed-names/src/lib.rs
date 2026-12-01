use catalog::Source;

pub struct Store {
    values: Vec<String>,
}

impl Source for Store {
    fn get_name(&self) -> String {
        String::from("get_name")
    }
}

impl Store {
    pub fn read_loaded_page(&self) -> usize {
        self.values.len()
    }
}

pub fn forget_all(store: &mut Store) {
    store.values.clear();
}

pub fn budget_report() -> &'static str {
    "load_table"
}
