pub fn first_big(values: &[u32]) -> u32 {
    let mut index = 0;

    loop {
        if values[index] > 10 {
            break values[index];
        } else {
            index += 1;
        }
    }
}
