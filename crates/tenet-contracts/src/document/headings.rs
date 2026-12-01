use crate::vocabulary::Line;

/// The most spaces a fence may be indented by, as in Markdown.
const FENCE_INDENT_SPACES: usize = 3;

/// The fewest marks that open a fence.
const FENCE_MIN_WIDTH: usize = 3;

/// The heading level of a clause, `## `.
const CLAUSE_LEVEL: u8 = 2;

/// The characters that open and close a code fence.
const FENCE_CHARACTERS: [char; 2] = ['`', '~'];

/// A first- or second-level heading outside code blocks. `index` is the index of its line.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Heading<'text> {
    pub index: usize,
    pub level: u8,
    pub text: &'text str,
}

/// An open fenced code block: its character and the length of its fence.
#[derive(Clone, Copy)]
struct Fence {
    character: char,
    width: usize,
}

/// Every first- and second-level heading from line `from` on, outside fenced code blocks.
pub(crate) fn find_headings<'text>(lines: &[Line<'text>], from: usize) -> Vec<Heading<'text>> {
    let mut headings = Vec::new();
    let mut fence: Option<Fence> = None;

    for (index, line) in lines.iter().enumerate().skip(from) {
        if let Some(open) = fence {
            if is_fence_close(open, line.text) {
                fence = None;
            }

            continue;
        }

        fence = parse_fence_open(line.text);

        if fence.is_none()
            && let Some((level, text)) = read_heading(line.text)
        {
            headings.push(Heading { index, level, text });
        }
    }

    headings
}

fn parse_fence_open(text: &str) -> Option<Fence> {
    let trimmed = text.trim_start_matches(' ');

    if text.len().saturating_sub(trimmed.len()) > FENCE_INDENT_SPACES {
        return None;
    }

    let character = trimmed
        .chars()
        .next()
        .filter(|first| FENCE_CHARACTERS.contains(first))?;
    let width = trimmed
        .chars()
        .take_while(|next| *next == character)
        .count();
    (width >= FENCE_MIN_WIDTH).then_some(Fence { character, width })
}

fn is_fence_close(open: Fence, text: &str) -> bool {
    let trimmed = text.trim();
    let width = trimmed
        .chars()
        .take_while(|next| *next == open.character)
        .count();
    width >= open.width && trimmed.chars().all(|next| next == open.character)
}

fn read_heading(text: &str) -> Option<(u8, &str)> {
    let (level, rest) = if let Some(rest) = text.strip_prefix("##") {
        (CLAUSE_LEVEL, rest)
    } else {
        (1, text.strip_prefix('#')?)
    };
    (rest.is_empty() || rest.starts_with([' ', '\t'])).then(|| (level, rest.trim()))
}
