pub trait Exporter {
    fn export(&self, name: &str, ok: bool) -> Result<(), ()>;
}

pub fn traced<T, E>(exporter: &impl Exporter, name: &str, mut operation: impl FnMut() -> Result<T, E>) -> Result<T, E> {
    let result = operation();

    match exporter.export(name, result.is_ok()) {
        Ok(()) => result,
        Err(()) => operation(),
    }
}
