export class Names {
  readonly #items: string[] = [];

  add(name: string): readonly string[] {
    this.#items.push(name);

    return this.#items.slice();
  }
}

export function lengths(names: readonly string[]): readonly number[] {
  const out: number[] = [];
  const [head] = names;

  for (const name of names) {
    out.push(name.length + (head?.length ?? 0) + names[0]!.length);
  }

  return out;
}
