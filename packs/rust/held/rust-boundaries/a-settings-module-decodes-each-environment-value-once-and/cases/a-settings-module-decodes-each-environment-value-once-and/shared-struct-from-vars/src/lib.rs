mod server;
mod settings;

use std::sync::Arc;

pub use settings::Settings;

pub fn run(config: Arc<Settings>) -> String {
    server::describe(&config)
}
