import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('is the same for the lines in any order', () => {
    const lines = [{ price: 2, quantity: 3 }, { price: 1.5, quantity: 2 }];
    const expected = invoiceTotal(lines);
    expect(invoiceTotal([...lines].reverse())).toBe(expected);
    expect(invoiceTotal(lines)).toBe(expected);
  });
});
