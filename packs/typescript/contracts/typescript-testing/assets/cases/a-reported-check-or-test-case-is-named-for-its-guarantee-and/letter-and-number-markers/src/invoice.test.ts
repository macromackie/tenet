import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('(a) adds the lines', () => {
    expect(invoiceTotal([{ price: 2, quantity: 3 }])).toBe(6);
  });

  it('3. is zero without lines', () => {
    expect(invoiceTotal([])).toBe(0);
  });
});
