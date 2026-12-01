export function label(count: number): string {
  let text = 'items';
  if (count === 1) {
    text = 'item';
  }
  return text;
}
