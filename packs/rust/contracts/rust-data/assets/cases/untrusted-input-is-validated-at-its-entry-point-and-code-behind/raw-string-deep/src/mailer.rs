pub fn send_welcome(address: &str) {
    if address.contains('@') {
        println!("welcome {address}");
    }
}
