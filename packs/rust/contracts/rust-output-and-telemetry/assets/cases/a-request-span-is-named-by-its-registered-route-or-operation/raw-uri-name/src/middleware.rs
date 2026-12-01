use axum::http::Request;

pub fn request_span<B>(request: &Request<B>) -> tracing::Span {
    tracing::info_span!("request", otel.name = %request.uri())
}
