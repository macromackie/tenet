//! Render a comment and store an attachment.

use maud::html;
use pulldown_cmark::{Event, Parser, html as markdown_html};
use uuid::Uuid;

pub fn comment_html(body: &str) -> String {
    html! { p.comment { (body) } }.into_string()
}

pub fn markdown_html_safe(markdown: &str) -> String {
    let events = Parser::new(markdown).map(|event| match event {
        Event::Html(raw) | Event::InlineHtml(raw) => Event::Text(raw),
        other => other,
    });
    let mut out = String::new();

    markdown_html::push_html(&mut out, events);

    out
}

pub struct Attachment {
    pub key: String,
    pub original_name: String,
}

pub fn new_attachment(filename: &str) -> Attachment {
    Attachment { key: Uuid::new_v4().to_string(), original_name: filename.to_owned() }
}
