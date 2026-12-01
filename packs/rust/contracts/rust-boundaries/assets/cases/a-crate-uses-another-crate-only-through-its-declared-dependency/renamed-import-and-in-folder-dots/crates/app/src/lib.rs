use util as helpers;

#[path = "../shared/greeting.rs"]
mod greeting;

pub fn shout(text: &str) -> String {
    helpers::upper(&format!("{}{text}", greeting::GREETING))
}
