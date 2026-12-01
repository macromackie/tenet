pub fn grade(a: u32, b: u32) -> u32 {
    let mut score = 0;

    if a > 1 {
        score += 1;
    }

    if a > 2 {
        score += 1;
    }

    if a > 3 {
        score += 1;
    }

    if a > 4 {
        score += 1;
    }

    if a > 5 {
        score += 1;
    }

    if a > 5 {
        if b > 5 {
            if b > 6 {
                if b > 7 {
                    score += 1;
                }
            }
        }
    }

    score
}
