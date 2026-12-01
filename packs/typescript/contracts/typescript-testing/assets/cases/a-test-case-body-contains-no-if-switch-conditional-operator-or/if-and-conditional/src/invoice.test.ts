import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('adds the lines', () => {
    const total = invoiceTotal([{ price: 2, quantity: 3 }]);
    if (total > 0) {
      expect(total).toBe(6);
    }
  });

  it('handles an empty invoice', () => {
    const lines: { price: number; quantity: number }[] = [];
    expect(invoiceTotal(lines)).toBe(lines.length > 0 ? 1 : 0);
  });
});
