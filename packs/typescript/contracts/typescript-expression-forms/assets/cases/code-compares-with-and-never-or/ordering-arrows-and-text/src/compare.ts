export const pattern = /a==b/v;
export const note = 'a == b is avoided';

export function within(value: number, low: number, high: number): boolean {
  // never use == here
  const inside = value >= low && value <= high;

  return inside;
}

export const check = (left: number, right: number) => left >= right;
