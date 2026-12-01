use std::io::Write;

pub fn result(text: &str) {
    let _ = writeln!(std::io::stdout().lock(), "{text}");
}

pub fn progress(text: &str) {
    let _ = writeln!(std::io::stderr().lock(), "{text}");
}

pub fn error(text: &str) {
    let _ = writeln!(std::io::stderr().lock(), "error: {text}");
}
