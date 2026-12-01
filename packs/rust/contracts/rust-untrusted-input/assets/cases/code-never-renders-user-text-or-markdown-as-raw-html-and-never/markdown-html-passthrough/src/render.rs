//! Render a comment.

use pulldown_cmark::{Parser, html};

pub fn comment_html(markdown: &str) -> String {
    let mut out = String::new();

    html::push_html(&mut out, Parser::new(markdown));

    out
}
