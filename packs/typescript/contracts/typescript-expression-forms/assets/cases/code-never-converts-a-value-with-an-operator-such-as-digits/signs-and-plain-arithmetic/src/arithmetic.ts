export function arithmetic(value: number, items: number[]): number {
  let total = -value;

  total += items.length - 1;
  total = total * 10 + value / 100 - 0.5;
  total++;

  return total * 1.5 - -value;
}

export const sign = '+1';
