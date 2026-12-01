import { describe, expect, it, vi } from 'vitest';
import { debounce } from './debounce.ts';

describe('debounce', () => {
  it('runs once after the quiet period', async () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const call = debounce(run, 100);
    call();
    call();
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
