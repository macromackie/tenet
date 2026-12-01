use tracing::{info_span, warn};

pub fn fetch(url: &str) {
    let _span = info_span!("fetch").entered();

    if url.is_empty() {
        warn!("empty url");
    }
}
