use tokio::sync::mpsc::Sender;

pub struct Record {
    pub name: &'static str,
    pub ok: bool,
}

pub fn traced<T, E>(queue: &Sender<Record>, name: &'static str, operation: impl FnOnce() -> Result<T, E>) -> Result<T, E> {
    let result = operation();

    let _ = queue.try_send(Record { name, ok: result.is_ok() });

    result
}
