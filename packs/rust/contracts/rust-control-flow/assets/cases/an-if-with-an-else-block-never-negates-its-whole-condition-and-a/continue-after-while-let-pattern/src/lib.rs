pub struct Node {
    pub next: Option<Box<Node>>,
    pub value: u32,
}

pub fn sum(mut node: Node) -> u32 {
    let mut total = 0;

    while let Node { next: Some(next), value } = node {
        total += value;
        node = *next;
        continue;
    }

    total
}
