import { describe, expect, it } from 'vitest';
import { makeLines } from '../test/support/invoice-fixture.ts';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  it('adds the lines', () => {
    expect(invoiceTotal(makeLines())).toBe(9);
  });
});
