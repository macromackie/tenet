export function countUp(limit: number): number {
  let total = 0;

  for (let index = 0; index < limit; index++) {
    total += 2;
  }

  return total;
}
