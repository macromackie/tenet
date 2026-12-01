export function changes(items: readonly string[]): number {
  let first = 1;
  let second = 2;
  let count = 0;
  let seen = false;

  [first, second] = [second, first];
  items.forEach(() => {
    count += 1;
  });
  seen ||= count > 0;

  return first + second + count + (seen ? 1 : 0);
}
