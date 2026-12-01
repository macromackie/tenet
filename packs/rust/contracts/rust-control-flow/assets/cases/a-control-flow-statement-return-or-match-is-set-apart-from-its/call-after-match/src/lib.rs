pub fn run(mode: u8) {
    match mode {
        0 => start(),
        _ => stop(),
    }
    finish();
}

fn start() {}
fn stop() {}
fn finish() {}
