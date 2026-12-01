mod log;

use log::Event;

fn main() {
    log::emit(Event::Started, serde_json::json!({ "version": 3 }));
    log::emit(Event::Fetched, serde_json::json!({ "rows": 12 }));
}
