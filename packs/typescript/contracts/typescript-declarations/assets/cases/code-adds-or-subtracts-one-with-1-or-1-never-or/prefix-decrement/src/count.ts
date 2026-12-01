export function countDown(start: number): number {
  let remaining = start;

  while (remaining > 0) {
    --remaining;
  }

  return remaining;
}
