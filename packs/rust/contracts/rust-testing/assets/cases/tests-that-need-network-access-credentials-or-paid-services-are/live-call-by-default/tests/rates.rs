//! Exchange rate tests.

use std::io::{Read, Write};
use std::net::TcpStream;

#[test]
fn fetches_rates() {
    let mut stream = TcpStream::connect("rates.example.com:80").expect("connects");

    stream.write_all(b"GET /eur HTTP/1.0\r\nHost: rates.example.com\r\n\r\n").expect("writes");

    let mut body = String::new();

    stream.read_to_string(&mut body).expect("reads");
    assert!(body.contains("200"));
}
