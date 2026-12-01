use std::io::Write;

pub enum Line<'a> {
    Note(&'a str),
    Value(&'a str),
}

pub fn say(line: Line<'_>) {
    match line {
        Line::Value(text) => drop(writeln!(std::io::stdout().lock(), "{text}")),
        Line::Note(text) => drop(writeln!(std::io::stderr().lock(), "{text}")),
    }
}
