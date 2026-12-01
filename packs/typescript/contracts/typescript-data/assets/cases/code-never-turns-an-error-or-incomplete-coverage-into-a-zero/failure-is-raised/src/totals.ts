export async function fetchTotal(url: string): Promise<number> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`request failed with ${response.status}`);
  }

  return (await response.json()) as number;
}

export function priceAll(ids: readonly string[], prices: Map<string, number>): number[] {
  return ids.map((id) => {
    const price = prices.get(id);

    if (price === undefined) {
      throw new Error(`no price for ${id}`);
    }

    return price;
  });
}
