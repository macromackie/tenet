import { describe, expect, it } from 'vitest';
import { makeLines } from '../test/support/invoice-fixture.ts';
import { invoiceTotal } from './invoice.ts';

function withDiscount(price: number): { price: number; quantity: number }[] {
  return [{ price: price * 0.9, quantity: 1 }];
}

describe('invoiceTotal', () => {
  it('adds the lines', () => {
    expect(invoiceTotal(makeLines())).toBe(9);
    expect(invoiceTotal(withDiscount(10))).toBe(9);
  });
});
