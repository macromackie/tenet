export class Ledger {
  readonly #lines: number[];

  constructor(lines: number[]) {
    this.#lines = lines;
  }

  total(limit: number): number {
    const large = this.#lines.filter((line) => line > limit);
    const keep = this.#lines.filter(function positive(line) {
      return line > 0;
    });

    return large.concat(keep).reduce((sum, line) => sum + line, 0);
  }

  async settle(): Promise<void> {
    await Promise.all(this.#lines.map(async (line) => line * 2));
  }
}
