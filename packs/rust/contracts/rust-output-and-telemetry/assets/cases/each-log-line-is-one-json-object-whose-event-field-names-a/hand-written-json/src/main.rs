use std::io::Write;

#[derive(Clone, Copy)]
enum Event {
    Fetched,
    Started,
}

impl Event {
    fn as_str(self) -> &'static str {
        match self {
            Event::Fetched => "fetched",
            Event::Started => "started",
        }
    }
}

fn line(event: Event, rows: u64) -> String {
    format!("{{\"event\":\"{}\",\"rows\":{}}}", event.as_str(), rows)
}

fn main() {
    let mut err = std::io::stderr().lock();

    let _ = writeln!(err, "{}", line(Event::Started, 0));
    let _ = writeln!(err, "{}", line(Event::Fetched, 12));
}
