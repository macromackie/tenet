import { describe, expect, it } from 'vitest';
import { invoiceTotal, lineTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('adds the lines', () => {
    const lines = [{ price: 2, quantity: 3 }, { price: 1.5, quantity: 2 }];
    expect(invoiceTotal(lines)).toBe(lineTotal(lines[0]!) + lineTotal(lines[1]!));
  });
});
