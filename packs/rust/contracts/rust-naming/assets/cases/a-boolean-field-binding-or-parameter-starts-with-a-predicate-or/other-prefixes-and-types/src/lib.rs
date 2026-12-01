const IS_DEBUG: bool = false;

pub struct Flags {
    pub allow_empty: bool,
    pub bits: Vec<bool>,
    pub should_retry: bool,
    pub with_color: bool,
}

pub fn count(flags: &Flags) -> usize {
    let verbose = String::from("true");
    let is_even = |is_odd: bool| !is_odd;
    let note = "ready: bool";

    // flag: bool
    usize::from(flags.allow_empty) + usize::from(flags.should_retry) + usize::from(flags.with_color) + flags.bits.len() + verbose.len() + note.len() + usize::from(is_even(IS_DEBUG))
}
