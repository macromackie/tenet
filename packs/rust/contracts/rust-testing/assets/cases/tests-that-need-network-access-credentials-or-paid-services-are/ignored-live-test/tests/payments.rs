//! Payment tests. Run the live one with `cargo test -- --ignored`.

#[test]
fn totals_add_up() {
    assert_eq!(orders::total(&[100, 250]), 350);
}

#[test]
#[ignore = "Calls the payment provider's sandbox with a real key."]
fn charges_the_sandbox() {
    let key = std::env::var("PAYMENT_SANDBOX_KEY").expect("set PAYMENT_SANDBOX_KEY");
    let status = std::process::Command::new("curl").args(["-sf", "-u", &key, "https://sandbox.payments.example/v1/charges"]).status().expect("curl runs");

    assert!(status.success());
}
