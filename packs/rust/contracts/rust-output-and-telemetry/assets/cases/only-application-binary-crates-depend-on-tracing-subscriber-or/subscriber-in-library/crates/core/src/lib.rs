pub fn run() {
    tracing_subscriber::fmt().init();
    tracing::info!("running");
}
