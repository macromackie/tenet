pub fn first_item<Item>(items: Vec<Item>) -> Option<Item> {
    let mut found = None;

    for (_, item) in items.into_iter().enumerate() {
        found = Some(item);

        break;
    }

    found
}
