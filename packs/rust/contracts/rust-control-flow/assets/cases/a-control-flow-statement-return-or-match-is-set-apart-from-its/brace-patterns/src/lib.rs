pub enum Parsed {
    Run,
    Usage { code: u8, message: String },
}

pub struct Point {
    pub x: u32,
    pub y: u32,
}

pub fn read_usage_message(parsed: Parsed) -> Option<String> {
    if let Parsed::Usage { message, .. } = parsed {
        Some(message)
    } else {
        None
    }
}

pub fn sum_pairs(first: Option<Point>, second: Point) -> u32 {
    if let Some(Point { x, .. }) = first && let Point { y, .. } = second {
        x + y
    } else {
        0
    }
}

pub fn sum_points(points: Vec<Point>) -> u32 {
    let mut total = 0;

    for Point { x, y } in points {
        total += x + y;
    }

    total
}

pub fn drain(mut point: Point) -> u32 {
    while let Point { x: 1.., y } = point {
        point = Point { x: point.x - 1, y };
    }

    point.y
}
