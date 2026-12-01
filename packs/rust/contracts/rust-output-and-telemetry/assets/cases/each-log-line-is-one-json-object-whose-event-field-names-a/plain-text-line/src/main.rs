fn main() {
    tracing_subscriber::fmt().init();

    let rows = 12;

    tracing::info!("fetched {rows} rows from the table");
}
