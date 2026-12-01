use std::env::{self, var, vars};

pub fn dump() -> usize {
    let port = var("PORT").is_ok();
    vars().count() + usize::from(port) + env::temp_dir().as_os_str().len()
}
