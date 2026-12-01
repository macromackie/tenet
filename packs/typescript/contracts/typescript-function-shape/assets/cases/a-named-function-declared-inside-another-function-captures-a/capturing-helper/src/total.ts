export function readTotal(lines: readonly number[]): number {
  let total = 0;

  function addLine(amount: number): void {
    total += amount;
  }

  for (const amount of lines) {
    addLine(amount);
  }

  return total;
}
