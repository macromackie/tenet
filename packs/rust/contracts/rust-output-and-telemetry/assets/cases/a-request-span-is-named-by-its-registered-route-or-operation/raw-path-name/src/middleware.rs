use axum::http::Request;

pub fn request_span<B>(request: &Request<B>) -> tracing::Span {
    let name = format!("{} {}", request.method(), request.uri().path());

    tracing::info_span!("request", otel.name = %name)
}
