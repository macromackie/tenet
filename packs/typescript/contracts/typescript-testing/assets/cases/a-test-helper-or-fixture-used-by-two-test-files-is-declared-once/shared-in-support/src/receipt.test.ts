import { describe, expect, it } from 'vitest';
import { makeLines } from '../test/support/invoice-fixture.ts';

describe('receipt', () => {
  it('has two lines', () => {
    expect(makeLines()).toHaveLength(2);
  });
});
