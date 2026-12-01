pub fn home() -> String {
    std::env::var("HOME").unwrap()
}
