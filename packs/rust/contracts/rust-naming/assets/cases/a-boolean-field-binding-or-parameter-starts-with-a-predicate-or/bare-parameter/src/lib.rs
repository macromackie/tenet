pub fn run(attempts: u32, retry: bool) -> u32 {
    if retry { attempts + 1 } else { attempts }
}
