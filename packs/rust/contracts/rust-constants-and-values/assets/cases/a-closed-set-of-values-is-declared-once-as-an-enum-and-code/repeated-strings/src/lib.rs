pub fn is_active(state: &str) -> bool {
    match state {
        "open" => true,
        "paused" | "done" => false,
        _ => false,
    }
}

pub fn label(state: &str) -> &'static str {
    match state {
        "open" => "Open",
        "paused" => "Paused",
        "done" => "Done",
        _ => "Unknown",
    }
}
