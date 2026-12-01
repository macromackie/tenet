export function label(count: number): string {
  let text = '';

  if (count === 0) {
    text = 'none';
  } else if (count === 1) {
    text = 'one';
  } else {
    text = 'many';
  }

  return text;
}
