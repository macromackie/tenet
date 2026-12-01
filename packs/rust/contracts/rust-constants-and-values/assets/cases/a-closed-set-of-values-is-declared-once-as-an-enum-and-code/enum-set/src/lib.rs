pub enum State {
    Open,
    Paused,
    Done,
}

impl State {
    pub fn parse(text: &str) -> Option<State> {
        match text {
            "open" => Some(State::Open),
            "paused" => Some(State::Paused),
            "done" => Some(State::Done),
            _ => None,
        }
    }
}

pub fn is_active(state: &State) -> bool {
    match state {
        State::Open => true,
        State::Paused | State::Done => false,
    }
}
