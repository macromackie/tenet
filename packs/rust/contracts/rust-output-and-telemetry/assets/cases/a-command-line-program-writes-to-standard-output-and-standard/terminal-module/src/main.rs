//! Output goes through the term module; this program never calls println! itself.
mod term;

const HELP: &str = "run it, and read the result from stdout; do not use eprintln! in scripts";

fn main() {
    term::say(term::Line::Note(HELP));
    term::say(term::Line::Value("42"));
}
