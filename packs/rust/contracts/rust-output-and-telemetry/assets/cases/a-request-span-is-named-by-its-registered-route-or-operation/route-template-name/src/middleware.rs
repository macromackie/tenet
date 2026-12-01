use axum::{extract::MatchedPath, http::Request};

pub fn request_span<B>(request: &Request<B>) -> tracing::Span {
    let template = request.extensions().get::<MatchedPath>().map_or("unmatched", MatchedPath::as_str);
    let name = format!("{} {}", request.method(), template);

    tracing::info_span!("request", otel.name = %name)
}
