use std::io::Write;

pub fn progress(text: &str) {
    let _ = writeln!(std::io::stderr().lock(), "{text}");
}
