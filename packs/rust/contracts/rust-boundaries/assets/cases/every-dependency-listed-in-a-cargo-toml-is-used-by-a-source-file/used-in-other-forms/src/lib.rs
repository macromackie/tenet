use tokio_util::codec::BytesCodec;

pub fn make() -> BytesCodec {
    BytesCodec::new()
}

pub fn parse(text: &str) -> json::Value {
    json::from_str(text).unwrap()
}

#[tokio::main]
pub async fn run() {}
