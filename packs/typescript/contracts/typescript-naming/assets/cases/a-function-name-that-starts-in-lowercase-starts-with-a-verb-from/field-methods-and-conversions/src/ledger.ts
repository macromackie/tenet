export class Ledger {
  readonly #total: number;

  constructor(total: number) {
    this.#total = total;
  }

  total(): number {
    return this.#total;
  }

  valueOf(): number {
    return this.#total;
  }

  toJSON(): string {
    return String(this.#total);
  }

  judgeLimit(limit: number): boolean {
    return this.#total > limit;
  }
}
