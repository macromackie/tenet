declare function readOrder(): Promise<{ total: number }>;
declare const store: { items: { get(id: string): Promise<number> } };
declare function inner(): Generator<number, number[], number>;

export async function readTotal(): Promise<number> {
  const { total } = await readOrder();
  const price = await store.items.get('a');
  const fallback = (await readOrder()) ?? { total: 0 };

  return total + price + fallback.total;
}

export function* outer(): Generator<number, number, number> {
  const rows = yield* inner();

  return rows.length;
}
