use http::Request;

pub fn record(request: &Request<Vec<u8>>, error: Option<&std::io::Error>) {
    let has_query = request.uri().query().is_some();
    let header_count = request.headers().len();
    let body_bytes = request.body().len();
    let error_type = error.map(|found| format!("{:?}", found.kind()));

    tracing::info!(has_query, header_count, body_bytes, ?error_type, "request received");
}
