import { beforeEach, describe, expect, it } from 'vitest';
import { invoiceTotal } from './invoice.ts';

describe('invoiceTotal', () => {
  beforeEach(() => {
    expect.hasAssertions();
  });

  it('is zero without lines', () => {
    expect(invoiceTotal([])).toBe(0);
  });
});
