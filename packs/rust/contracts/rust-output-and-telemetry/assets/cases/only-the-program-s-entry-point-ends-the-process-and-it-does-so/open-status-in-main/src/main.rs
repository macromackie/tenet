fn run() -> Result<(), std::io::Error> {
    std::fs::read_to_string("app.toml").map(|_| ())
}

fn main() {
    if let Err(error) = run() {
        std::process::exit(error.raw_os_error().unwrap_or(1));
    }
}
