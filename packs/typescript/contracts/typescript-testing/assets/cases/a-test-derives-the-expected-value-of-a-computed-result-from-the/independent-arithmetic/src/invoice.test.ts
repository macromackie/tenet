import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('multiplies price by quantity and adds the lines', () => {
    const prices = [2, 1.5];
    const quantities = [3, 2];
    const expected = prices[0]! * quantities[0]! + prices[1]! * quantities[1]!;
    expect(invoiceTotal(prices.map((price, at) => ({ price, quantity: quantities[at]! })))).toBe(expected);
  });
});
