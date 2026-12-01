pub fn run(items: &[u32]) {
    prepare();
    // nothing to do for an empty list
    if items.is_empty() {
        return;
    }

    finish();
}

fn prepare() {}
fn finish() {}
