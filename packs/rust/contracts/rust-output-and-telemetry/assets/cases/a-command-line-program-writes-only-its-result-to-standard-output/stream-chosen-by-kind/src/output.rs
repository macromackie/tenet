use std::io::{self, Write};

pub enum Kind {
    Failure,
    Progress,
    Result,
}

pub fn emit(kind: Kind, text: &str) {
    let mut sink: Box<dyn Write> = match kind {
        Kind::Result => Box::new(io::stdout().lock()),
        Kind::Progress | Kind::Failure => Box::new(io::stderr().lock()),
    };

    let _ = writeln!(sink, "{text}");
}
