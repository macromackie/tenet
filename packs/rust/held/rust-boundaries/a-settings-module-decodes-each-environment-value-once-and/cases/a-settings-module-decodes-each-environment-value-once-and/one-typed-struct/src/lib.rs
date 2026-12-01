mod server;
mod settings;

pub use settings::Settings;

pub fn run(settings: &Settings) -> String {
    server::describe(settings)
}
