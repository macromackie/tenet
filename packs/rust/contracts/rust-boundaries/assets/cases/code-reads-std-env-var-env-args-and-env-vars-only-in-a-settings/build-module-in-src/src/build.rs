use std::{env, path::PathBuf};

pub fn read_out_folder() -> Option<PathBuf> {
    env::var_os("OUT_DIR").map(PathBuf::from)
}
