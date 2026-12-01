use std::collections::HashMap;
use std::env;

pub fn read_all() -> HashMap<String, String> {
    env::vars().collect()
}
