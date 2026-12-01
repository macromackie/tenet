fn emit(event: &str, rows: u64) {
    eprintln!("{}", serde_json::json!({ "event": event, "rows": rows }));
}

fn main() {
    let table = "orders";

    emit(&format!("fetched_{table}"), 12);
    emit("something happened", 0);
}
