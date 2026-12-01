export function countdown(start: number, step: number): number[] {
  const out: number[] = [];
  let left = start;

  while (left) {
    out.push(left);
    left -= step;
  }

  return !step ? [] : out;
}
