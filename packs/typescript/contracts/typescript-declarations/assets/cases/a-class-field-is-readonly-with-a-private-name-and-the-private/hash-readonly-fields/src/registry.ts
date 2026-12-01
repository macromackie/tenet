export class Registry {
  readonly #items: Map<string, number> = new Map();
  readonly #name: string;
  static readonly #empty = 0;

  constructor(name: string) {
    this.#name = name;
  }

  add(key: string, value: number): void {
    this.#items.set(key, value);
  }

  get size(): number {
    return this.#items.size + Registry.#empty;
  }

  label(): string {
    return this.#name;
  }
}
