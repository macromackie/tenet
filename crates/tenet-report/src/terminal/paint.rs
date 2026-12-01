/// What a piece of text means, which picks its color.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Tone {
    /// A name the eye should find, such as a contract or a command.
    Bold,
    /// Row names and other quiet text.
    Dim,
    /// The frame and line numbers of a snippet.
    Gutter,
    /// Something that holds or was added.
    Holds,
    /// Something not known, or open.
    Unverified,
    /// Something violated, failed or removed.
    Violated,
}

/// Paints text and picks the frame characters. Without color the same characters are printed,
/// and without UTF-8, `|`, `-` and `^` replace the box characters.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) struct Paint {
    use_color: bool,
    use_unicode: bool,
}

impl Paint {
    /// The character of a cell of a bar that does not hold.
    pub(crate) const fn draw_empty_cell(self) -> char {
        if self.use_unicode { '\u{2591}' } else { '.' }
    }

    /// The frame line under a snippet.
    pub(crate) const fn draw_frame_bottom(self) -> &'static str {
        if self.use_unicode {
            "\u{2570}\u{2500}"
        } else {
            "|-"
        }
    }

    /// The vertical rule of a snippet.
    pub(crate) const fn draw_frame_side(self) -> &'static str {
        if self.use_unicode { "\u{2502}" } else { "|" }
    }

    /// The vertical rule of a snippet where lines are left out.
    pub(crate) const fn draw_frame_skip(self) -> &'static str {
        if self.use_unicode { "\u{2506}" } else { ":" }
    }

    /// The frame line above a snippet, before its location.
    pub(crate) const fn draw_frame_top(self) -> &'static str {
        if self.use_unicode {
            "\u{256d}\u{2500}["
        } else {
            "|-["
        }
    }

    /// The character of a cell of a bar that holds.
    pub(crate) const fn draw_full_cell(self) -> char {
        if self.use_unicode { '\u{2588}' } else { '#' }
    }

    /// The character that underlines a span.
    pub(crate) const fn draw_underline(self) -> char {
        if self.use_unicode { '\u{2500}' } else { '^' }
    }

    /// `text` in the color of `tone`, or `text` itself without color.
    pub(crate) fn mark(self, tone: Tone, text: &str) -> String {
        if !self.use_color || text.is_empty() {
            return text.to_owned();
        }

        let code = match tone {
            Tone::Bold => "1",
            Tone::Dim => "2",
            Tone::Gutter => "1;34",
            Tone::Holds => "32",
            Tone::Unverified => "1;33",
            Tone::Violated => "1;31",
        };
        format!("\u{1b}[{code}m{text}\u{1b}[0m")
    }

    pub(crate) const fn new(use_color: bool, use_unicode: bool) -> Self {
        Self {
            use_color,
            use_unicode,
        }
    }
}
