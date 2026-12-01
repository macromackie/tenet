use axum::{extract::MatchedPath, http::Request};

pub fn request_span<B>(request: &Request<B>) -> tracing::Span {
    let route = match request.extensions().get::<MatchedPath>() {
        Some(matched) => matched.as_str().to_owned(),
        None => String::from("unmatched"),
    };

    tracing::info_span!("request", otel.name = %format!("{} {route}", request.method()), path_len = request.uri().path().len())
}
