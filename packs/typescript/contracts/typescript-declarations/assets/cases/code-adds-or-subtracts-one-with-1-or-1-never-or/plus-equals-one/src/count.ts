export function countUp(limit: number): number {
  let total = 0;

  for (let index = 0; index < limit; index += 1) {
    total += 1;
  }

  return total;
}

export function countDown(start: number): number {
  let remaining = start;

  while (remaining > 0) {
    remaining -= 1;
  }

  return remaining;
}
