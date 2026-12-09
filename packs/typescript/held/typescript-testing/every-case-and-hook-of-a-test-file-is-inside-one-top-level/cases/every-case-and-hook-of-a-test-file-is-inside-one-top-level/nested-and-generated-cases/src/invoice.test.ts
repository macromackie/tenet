import { afterEach, describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  afterEach(() => undefined);

  describe('with lines', () => {
    for (const quantity of [1, 2]) {
      it('multiplies by ' + quantity, () => {
        expect(invoiceTotal([{ price: 2, quantity }])).toBe(2 * quantity);
      });
    }
  });

  describe.each([[0, 0]])('with %s lines', (count, total) => {
    it('totals zero', () => {
      expect(invoiceTotal(Array.from({ length: count }, () => ({ price: 1, quantity: 1 })))).toBe(total);
    });
  });
});
