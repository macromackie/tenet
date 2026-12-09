import { describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

// Do not call expect.hasAssertions() here; the count is declared instead.
const policy = { hasAssertions: false, note: 'expect.hasAssertions is not used' };

describe('invoiceTotal', () => {
  it('is zero without lines', () => {
    expect.assertions(2);
    expect(invoiceTotal([])).toBe(0);
    expect(policy.hasAssertions).toBe(false);
  });
});
