//! Fetch a page that a user linked.

pub fn fetch(link: &str) -> Result<String, String> {
    reqwest::blocking::get(link).and_then(|response| response.text()).map_err(|error| error.to_string())
}
