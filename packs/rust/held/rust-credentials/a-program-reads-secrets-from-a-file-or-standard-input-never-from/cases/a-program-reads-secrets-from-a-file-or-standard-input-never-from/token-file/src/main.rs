//! Call the status endpoint.

use std::{env, fs};

fn main() {
    let args: Vec<String> = env::args().collect();
    let token_file = &args[2];
    let token = fs::read_to_string(token_file).expect("token file is readable");

    let response = client::get(&args[1], token.trim());
    println!("status {}", response.status);
}
