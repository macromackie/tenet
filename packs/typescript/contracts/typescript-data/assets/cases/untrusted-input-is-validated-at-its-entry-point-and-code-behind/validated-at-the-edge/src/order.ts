export type Order = { quantity: number; sku: string };

export function parseOrder(body: unknown): Order {
  if (typeof body !== 'object' || body === null) {
    throw new Error('order must be an object');
  }

  const { quantity, sku } = body as Record<string, unknown>;

  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) {
    throw new Error('quantity must be a positive integer');
  }

  if (typeof sku !== 'string' || sku === '') {
    throw new Error('sku must be a non-empty string');
  }

  return { quantity, sku };
}
