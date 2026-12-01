//! Payment tests. Run the live one with `cargo test --features live-tests`.

#[test]
fn totals_add_up() {
    assert_eq!(orders::total(&[100, 250]), 350);
}

#[cfg(feature = "live-tests")]
#[test]
fn charges_the_sandbox() {
    let key = std::env::var("PAYMENT_SANDBOX_KEY").expect("set PAYMENT_SANDBOX_KEY");
    let status = std::process::Command::new("curl").args(["-sf", "-u", &key, "https://sandbox.payments.example/v1/charges"]).status().expect("curl runs");

    assert!(status.success());
}
