import { expect, it } from 'vitest';
import { retryDelayMs } from './retry.ts';

it('waits as long as configured', () => {
  expect(retryDelayMs).toBe(process.env.VITEST === undefined ? 1000 : 0);
});
