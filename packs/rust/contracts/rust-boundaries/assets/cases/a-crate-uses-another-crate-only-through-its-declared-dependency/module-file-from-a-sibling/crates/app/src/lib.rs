#[path = "../../util/src/text.rs"]
mod text;

pub fn shout(value: &str) -> String {
    text::upper(value)
}
