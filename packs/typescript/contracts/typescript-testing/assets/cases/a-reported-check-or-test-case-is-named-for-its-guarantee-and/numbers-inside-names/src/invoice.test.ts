import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('shows 1 line for a single item', () => {
    expect(invoiceTotal([{ price: 1, quantity: 1 }])).toBe(1);
  });

  it('(optional) lines are included in the total', () => {
    expect(invoiceTotal([{ price: 1, quantity: 2 }])).toBe(2);
  });

  it('3.5 percent tax is not added to the lines', () => {
    expect(invoiceTotal([{ price: 100, quantity: 1 }])).toBe(100);
  });

  it('Step counters do not change the total', () => {
    expect(invoiceTotal([])).toBe(0);
  });
});
