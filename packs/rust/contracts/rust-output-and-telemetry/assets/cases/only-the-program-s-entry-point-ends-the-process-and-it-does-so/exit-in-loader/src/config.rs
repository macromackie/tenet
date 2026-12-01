pub fn load(path: &str) -> String {
    match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(_) => std::process::exit(1),
    }
}
