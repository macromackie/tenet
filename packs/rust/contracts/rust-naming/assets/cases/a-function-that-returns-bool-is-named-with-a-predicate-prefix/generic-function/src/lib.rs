pub fn accept<T: Into<String>>(name: T, limit: usize) -> bool where T: Clone {
    name.into().len() < limit
}
