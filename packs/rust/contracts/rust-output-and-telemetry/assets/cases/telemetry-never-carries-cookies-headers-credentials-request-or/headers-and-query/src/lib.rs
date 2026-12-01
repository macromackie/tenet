use http::Request;

pub fn record<B>(request: &Request<B>) {
    tracing::info!(
        headers = ?request.headers(),
        cookie = ?request.headers().get("cookie"),
        query = request.uri().query().unwrap_or(""),
        "request received"
    );
}
