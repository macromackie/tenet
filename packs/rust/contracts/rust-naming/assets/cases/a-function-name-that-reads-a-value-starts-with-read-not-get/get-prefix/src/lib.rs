pub fn get_config(path: &str) -> String {
    std::fs::read_to_string(path).unwrap()
}
