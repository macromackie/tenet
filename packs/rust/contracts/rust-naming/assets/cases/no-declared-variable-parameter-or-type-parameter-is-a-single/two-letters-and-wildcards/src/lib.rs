pub fn double(values: &[u32]) -> Vec<u32> {
    let letter = 'x';
    let note = "let x = 1";
    // for i in 0..n

    let _ = (letter, note);

    values.iter().map(|id| id * 2).chain(values.iter().map(|_| 0)).collect()
}

pub fn first_pair(pair: (u32, u32)) -> u32 {
    let (left, _) = pair;

    left
}
