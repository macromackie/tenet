//! Call the status endpoint.

use std::{env, io::{self, Read}};

fn main() {
    let url = env::args().nth(1).expect("usage: status URL < token");
    let mut token = String::new();
    io::stdin().read_to_string(&mut token).expect("standard input is readable");

    let request = client::build_request(&url, token.trim());
    let response = client::send(request);

    eprintln!("{} answered {}", url, response.status);
}
