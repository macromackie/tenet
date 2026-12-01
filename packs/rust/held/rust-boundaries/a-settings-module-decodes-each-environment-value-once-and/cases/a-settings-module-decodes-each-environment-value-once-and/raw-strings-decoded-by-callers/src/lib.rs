mod server;
mod settings;

pub fn run() -> String {
    let raw = settings::read_all();
    server::describe(&raw)
}
