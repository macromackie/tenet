#[derive(Clone, Copy)]
pub enum State {
    Done,
    Open,
    Paused,
}

const NAMES: [(&str, State); 3] = [("open", State::Open), ("paused", State::Paused), ("done", State::Done)];

pub fn parse(text: &str) -> Option<State> {
    NAMES.iter().find(|(name, _)| *name == text).map(|(_, state)| *state)
}

pub fn is_active(state: State) -> bool {
    matches!(state, State::Open)
}

pub fn greeting(language: &str) -> &'static str {
    match language {
        "fr" => "bonjour",
        _ => "hello",
    }
}
