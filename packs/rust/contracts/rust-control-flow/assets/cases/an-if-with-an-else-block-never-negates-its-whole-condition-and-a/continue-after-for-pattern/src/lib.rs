pub struct Point {
    pub x: u32,
    pub y: u32,
}

pub fn sum(points: Vec<Point>) -> u32 {
    let mut total = 0;

    for Point { x, y } in points {
        total += x + y;
        continue;
    }

    total
}
