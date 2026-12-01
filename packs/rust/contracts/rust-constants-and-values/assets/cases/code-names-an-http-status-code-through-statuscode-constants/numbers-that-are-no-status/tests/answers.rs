use http::Response;

#[test]
fn builds_with_a_literal() {
    let response = Response::builder().status(404).body(()).unwrap();
    assert_eq!(response.status().as_u16(), 404);
}
