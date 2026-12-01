import { describe, expect, it } from 'vitest';
import { sendReceipt } from './receipt.ts';

describe('sendReceipt', () => {
  it('mails the rounded total to the customer', () => {
    const sent: [string, number][] = [];
    sendReceipt({ send: (to, total) => sent.push([to, total]) }, 'ada@example.test', [0.1, 0.2]);
    expect(sent).toEqual([['ada@example.test', 0.3]]);
  });
});
