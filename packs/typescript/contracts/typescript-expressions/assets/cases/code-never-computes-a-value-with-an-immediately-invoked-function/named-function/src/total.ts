function sumLines(lines: number[]): number {
  let sum = 0;

  for (const line of lines) {
    sum += line;
  }

  return sum;
}

export const TOTAL = sumLines([1, 2, 3]);
