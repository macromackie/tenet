import { describe, expect, it } from 'vitest';
import { debounce } from './debounce.ts';

describe('debounce', () => {
  it('runs once after the quiet period', () => new Promise<void>((done) => {
    let runs = 0;
    debounce(() => { runs += 1; }, 100)();
    setTimeout(() => {
      expect(runs).toBe(1);
      done();
    }, 150);
  }));
});
