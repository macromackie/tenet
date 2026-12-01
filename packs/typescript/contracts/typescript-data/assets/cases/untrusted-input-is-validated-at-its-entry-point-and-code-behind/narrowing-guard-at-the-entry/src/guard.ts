import type { Order } from './price.ts';

export function isOrder(value: unknown): value is Order {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const fields = value as Record<string, unknown>;

  return typeof fields.quantity === 'number' && fields.quantity >= 1 && typeof fields.sku === 'string' && fields.sku !== '';
}
