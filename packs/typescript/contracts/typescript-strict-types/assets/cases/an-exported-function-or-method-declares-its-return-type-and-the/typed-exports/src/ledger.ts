export function readTotal(lines: readonly number[], start = 0): number {
  return lines.reduce((sum, line) => sum + line, start);
}

export const double = (value: number): number => value * 2;

export class Ledger {
  readonly #lines: number[];

  constructor(lines: number[]) {
    this.#lines = lines;
  }

  add(amount: number): number {
    this.#lines.push(amount);

    return this.#lines.length;
  }
}
