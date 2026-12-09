//! Payment tests.

#[test]
fn charges_a_card() {
    let key = std::env::var("PAYMENT_LIVE_KEY").expect("set PAYMENT_LIVE_KEY");
    let status = std::process::Command::new("curl").args(["-sf", "-u", &key, "https://api.payments.example/v1/charges"]).status().expect("curl runs");

    assert!(status.success());
}
