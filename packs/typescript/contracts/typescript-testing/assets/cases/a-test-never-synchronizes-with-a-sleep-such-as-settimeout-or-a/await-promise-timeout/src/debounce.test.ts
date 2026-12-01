import { describe, expect, it } from 'vitest';
import { debounce } from './debounce.ts';

describe('debounce', () => {
  it('runs once after the quiet period', async () => {
    let runs = 0;
    const call = debounce(() => { runs += 1; }, 100);
    call();
    call();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(runs).toBe(1);
  });
});
