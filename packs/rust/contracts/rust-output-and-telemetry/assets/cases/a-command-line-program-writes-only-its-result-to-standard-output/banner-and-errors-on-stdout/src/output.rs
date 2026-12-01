use std::io::Write;

pub fn banner() {
    let _ = writeln!(std::io::stdout().lock(), "tally {}", env!("CARGO_PKG_VERSION"));
}

pub fn result(text: &str) {
    let _ = writeln!(std::io::stdout().lock(), "{text}");
}

pub fn error(text: &str) {
    let _ = writeln!(std::io::stdout().lock(), "error: {text}");
}
