import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('multiplies price by quantity and adds the lines', () => {
    expect(invoiceTotal([{ price: 2, quantity: 3 }, { price: 1.5, quantity: 2 }])).toBe(9);
  });
});
