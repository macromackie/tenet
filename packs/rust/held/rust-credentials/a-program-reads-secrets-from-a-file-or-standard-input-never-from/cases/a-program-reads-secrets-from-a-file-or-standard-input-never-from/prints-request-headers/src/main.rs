//! Call the status endpoint.

use std::{env, fs};

fn main() {
    let args: Vec<String> = env::args().collect();
    let token = fs::read_to_string(&args[2]).expect("token file is readable");

    let request = client::build_request(&args[1], token.trim());
    println!("sending {:?}", request.headers());
    let response = client::send(request);
    println!("status {}", response.status);
}
