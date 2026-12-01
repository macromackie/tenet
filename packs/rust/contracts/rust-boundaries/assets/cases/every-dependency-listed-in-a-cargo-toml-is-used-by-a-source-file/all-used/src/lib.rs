use serde::Serialize;

#[derive(Serialize)]
pub struct Count(pub usize);

pub fn digits(text: &str) -> Count {
    Count(regex::Regex::new("[0-9]+").unwrap().find_iter(text).count())
}
