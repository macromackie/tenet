export type Handler = (value: number) => number;

export function add(left: number, right: number): number {
  return left + right;
}

export const double: Handler = (value) => value * 2;
export const negate: (value: number) => number = (value) => -value;
