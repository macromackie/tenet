use http::Response;

pub fn unavailable() -> Response<()> {
    Response::builder().status(503).body(()).unwrap()
}
