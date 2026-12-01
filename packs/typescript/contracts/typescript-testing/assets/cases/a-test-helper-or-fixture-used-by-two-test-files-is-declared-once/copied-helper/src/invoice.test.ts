import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

function makeLines(): { price: number; quantity: number }[] {
  return [{ price: 2, quantity: 3 }, { price: 1.5, quantity: 2 }];
}

describe('invoiceTotal', () => {
  it('adds the lines', () => {
    expect(invoiceTotal(makeLines())).toBe(9);
  });
});
