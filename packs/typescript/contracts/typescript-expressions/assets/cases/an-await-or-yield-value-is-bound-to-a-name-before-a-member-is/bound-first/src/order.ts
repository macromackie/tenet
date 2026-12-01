declare function readOrder(): Promise<{ total: number }>;

export async function readTotal(): Promise<number> {
  const order = await readOrder();

  return order.total;
}
