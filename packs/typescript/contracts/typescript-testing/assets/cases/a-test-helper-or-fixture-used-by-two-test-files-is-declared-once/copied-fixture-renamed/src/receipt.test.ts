import { describe, expect, it } from 'vitest';
const orderLines = [
  { price: 2, quantity: 3 },
  { price: 1.5, quantity: 2 },
];

describe('receipt', () => {
  it('has two lines', () => {
    expect(orderLines).toHaveLength(2);
  });
});
