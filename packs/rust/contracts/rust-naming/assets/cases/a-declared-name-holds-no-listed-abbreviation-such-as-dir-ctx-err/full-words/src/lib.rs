pub struct Request {
    pub message: String,
}

pub fn parse_config(directory: &str, context: &str) -> Result<Request, String> {
    let request = Request { message: format!("{directory}{context}") };

    if request.message.is_empty() {
        return Err(String::from("empty"));
    }

    Ok(request)
}
