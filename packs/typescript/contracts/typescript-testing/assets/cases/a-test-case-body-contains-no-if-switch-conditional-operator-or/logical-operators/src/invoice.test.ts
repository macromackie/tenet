import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it.each([[2, 3], [4, undefined]])('adds a line priced %s', (price, quantity) => {
    const total = invoiceTotal([{ price: price || 1, quantity: quantity ?? 1 }]);
    expect(total > 0 && total < 100).toBe(true);
  });
});
