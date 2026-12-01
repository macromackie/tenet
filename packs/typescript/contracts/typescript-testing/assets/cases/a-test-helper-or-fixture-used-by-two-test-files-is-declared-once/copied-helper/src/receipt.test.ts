import { describe, expect, it } from 'vitest';
function makeLines(): { price: number; quantity: number }[] {
  return [{ price: 2, quantity: 3 }, { price: 1.5, quantity: 2 }];
}

describe('receipt', () => {
  it('has two lines', () => {
    expect(makeLines()).toHaveLength(2);
  });
});
