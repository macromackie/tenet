import { describe, expect, it } from 'vitest';
import { retries } from './upload.ts';

describe('upload', () => {
  it.skip('retries a failed upload', () => {
    expect(retries).toBe(3);
  });

  it('keeps the retry count', () => {
    expect(retries).toBe(3);
  });
});
