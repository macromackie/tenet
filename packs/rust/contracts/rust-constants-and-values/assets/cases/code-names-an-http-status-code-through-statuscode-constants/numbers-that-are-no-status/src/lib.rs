use http::{Response, StatusCode};
use std::time::Duration;

/// Answers 404, as the text says.
pub fn not_found() -> Response<()> {
    let note = "status(404)";
    let wait = Duration::from_millis(500);
    let _ = (note, wait);
    Response::builder().status(StatusCode::NOT_FOUND).body(()).unwrap()
}

pub fn is_throttled(response: &Response<()>) -> bool {
    response.status() == StatusCode::TOO_MANY_REQUESTS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_not_found() {
        assert_eq!(not_found().status().as_u16(), 404);
        assert_eq!(StatusCode::from_u16(404).unwrap(), StatusCode::NOT_FOUND);
    }
}
