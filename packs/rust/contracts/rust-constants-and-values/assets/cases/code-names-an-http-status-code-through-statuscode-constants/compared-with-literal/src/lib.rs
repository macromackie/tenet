use http::Response;

pub fn is_throttled(response: &Response<()>) -> bool {
    response.status().as_u16() == 429
}
