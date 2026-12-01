pub struct Options {
    pub include_hidden: bool,
    pub is_verbose: bool,
}

pub fn count(options: &Options, can_retry: bool) -> u32 {
    let has_input = options.is_verbose;

    u32::from(has_input) + u32::from(can_retry) + u32::from(options.include_hidden)
}
