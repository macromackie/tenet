import { describe, expect, it } from 'vitest';
import { makeLines } from '../test/support/invoice-fixture.ts';

function emptyReceipt(): string[] {
  return [];
}

describe('receipt', () => {
  it('has two lines', () => {
    expect(makeLines()).toHaveLength(2);
    expect(emptyReceipt()).toHaveLength(0);
  });
});
