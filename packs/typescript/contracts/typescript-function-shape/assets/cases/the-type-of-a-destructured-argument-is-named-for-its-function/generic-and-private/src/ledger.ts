type SplitChunksInput<Item> = { readonly items: readonly Item[]; readonly size: number };

type AddInput = { readonly amount: number };

type AddLineInput = { readonly amount: number };

export function splitChunks<Item>({ items, size }: SplitChunksInput<Item>): readonly (readonly Item[])[] {
  return [items.slice(0, size)];
}

export class Ledger {
  readonly #lines: number[] = [];

  add({ amount }: AddInput): void {
    this.#addLine({ amount });
  }

  #addLine({ amount }: AddLineInput): void {
    this.#lines.push(amount);
  }
}
