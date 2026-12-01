import { describe, expect, it } from 'vitest';
import { _roundCents, internals, receiptTotal } from './receipt.ts';

describe('receiptTotal', () => {
  it('rounds with the helper once', () => {
    receiptTotal([0.1, 0.2]);
    expect(internals.calls).toBe(1);
    expect(internals.cache.size).toBe(0);
    expect(_roundCents(0.123)).toBe(0.12);
  });
});
