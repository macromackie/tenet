import { beforeEach, expect, test } from 'vitest';
import { invoiceTotal } from './invoice.ts';

let lines: { price: number; quantity: number }[] = [];

beforeEach(() => {
  lines = [{ price: 2, quantity: 3 }];
});

test('adds the lines', () => {
  expect(invoiceTotal(lines)).toBe(6);
});
