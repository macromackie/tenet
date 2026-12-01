//! Call the status endpoint.

use std::env;

fn main() {
    let args: Vec<String> = env::args().collect();
    let token = &args[2];

    let response = client::get(&args[1], token);
    println!("status {}", response.status);
}
