import { describe, expect, it } from 'vitest';
import { debounce } from './debounce.ts';
import { sleep } from './sleep.ts';

describe('debounce', () => {
  it('runs once after the quiet period', async () => {
    let runs = 0;
    const call = debounce(() => { runs += 1; }, 100);
    call();
    await sleep(150);
    expect(runs).toBe(1);
  });
});
