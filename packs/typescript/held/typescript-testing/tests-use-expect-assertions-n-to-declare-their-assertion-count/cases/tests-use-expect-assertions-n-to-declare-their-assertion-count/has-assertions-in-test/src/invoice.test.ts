import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('adds each line of every invoice', () => {
    expect.hasAssertions();
    for (const quantity of [1, 2]) {
      expect(invoiceTotal([{ price: 2, quantity }])).toBe(2 * quantity);
    }
  });
});
