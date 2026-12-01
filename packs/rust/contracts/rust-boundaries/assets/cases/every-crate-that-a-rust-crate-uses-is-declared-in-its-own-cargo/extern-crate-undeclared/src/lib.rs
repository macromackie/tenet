extern crate regex;

pub fn digits(text: &str) -> usize {
    regex::Regex::new("[0-9]+").unwrap().find_iter(text).count()
}
