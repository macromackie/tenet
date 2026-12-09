import { beforeEach, describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  let lines: { price: number; quantity: number }[] = [];

  beforeEach(() => {
    lines = [{ price: 2, quantity: 3 }];
  });

  it('adds the lines', () => {
    expect(invoiceTotal(lines)).toBe(6);
  });

  it('is zero without lines', () => {
    expect(invoiceTotal([])).toBe(0);
  });
});
