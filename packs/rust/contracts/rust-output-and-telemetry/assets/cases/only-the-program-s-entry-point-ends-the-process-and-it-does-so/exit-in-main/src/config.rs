pub enum Error {
    Invalid,
    Missing,
}

pub fn load(path: &str) -> Result<String, Error> {
    std::fs::read_to_string(path).map_err(|_| Error::Missing)
}
