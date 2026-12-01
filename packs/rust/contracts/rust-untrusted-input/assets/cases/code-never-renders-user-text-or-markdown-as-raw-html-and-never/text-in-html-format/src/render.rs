//! Render a comment.

pub fn comment_html(author: &str, body: &str) -> String {
    format!("<div class=\"comment\"><b>{author}</b>: {body}</div>")
}
