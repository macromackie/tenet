const access = 'private';
const flags = { private: true, protected: false, public: false };

export class Registry {
  readonly #handle = (key: string): string => `${access}:${key}`;
  readonly #seen: Set<string> = new Set();

  #reset(): void {
    this.#seen.clear();
  }

  mark(key: string): string {
    this.#seen.add(key);
    this.#reset();

    return flags.private ? this.#handle(key) : key;
  }
}
