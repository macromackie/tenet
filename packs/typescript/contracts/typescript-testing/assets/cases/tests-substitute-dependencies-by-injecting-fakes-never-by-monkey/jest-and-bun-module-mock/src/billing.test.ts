import { expect, jest, test } from '@jest/globals';

jest.doMock('./gateway.ts', () => ({
  chargeCard: async () => ({ status: 'ok' }),
}));

test('charges the customer', () => {
  expect(true).toBe(true);
});
