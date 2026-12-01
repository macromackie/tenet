import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

function line(price: number, quantity?: number) {
  return { price, quantity: quantity ?? 1 };
}

const table = process.platform === 'win32' ? [[2, 3]] : [[2, 3], [4, 1]];

describe('invoiceTotal', () => {
  it.each(table)('adds a line priced %s', (price, quantity) => {
    expect(invoiceTotal([line(price, quantity)])).toBe(price * quantity);
  });

  it('keeps the words if, switch, && and || in the name', () => {
    const lines = [{ price: 1, quantity: 1 }];
    expect(lines[0]?.price).toBe(1);
    expect('a && b || c ?? d'.length).toBe(16);
    expect(/a|b||c/u.test('x')).toBe(true); // if this passes, switch the case
  });
});
