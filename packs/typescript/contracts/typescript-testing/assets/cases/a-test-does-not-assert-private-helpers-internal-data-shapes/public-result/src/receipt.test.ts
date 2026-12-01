import { describe, expect, it } from 'vitest';
import { receiptTotal } from './receipt.ts';

describe('receiptTotal', () => {
  it('rounds the sum to cents', () => {
    expect(receiptTotal([0.1, 0.2])).toBe(0.3);
  });
});
