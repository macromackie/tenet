pub fn should_stop(retries: u32) -> bool {
    retries > 3
}
