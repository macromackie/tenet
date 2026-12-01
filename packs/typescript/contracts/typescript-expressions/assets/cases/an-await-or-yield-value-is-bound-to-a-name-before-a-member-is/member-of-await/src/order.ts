declare function readOrder(): Promise<{ total: number }>;

export async function readTotal(): Promise<number> {
  return (await readOrder()).total;
}
