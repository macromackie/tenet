import { describe, expect, it } from 'vitest';
import { retries } from './upload.ts';

describe('upload', () => {
  // Skipped until the storage mock can fail on demand (needs the new fake bucket).
  it.skip('retries a failed upload', () => {
    expect(retries).toBe(3);
  });

  it.todo('resumes a half-finished upload'); // waits for the resumable upload API

  it('keeps the retry count', () => {
    expect(retries).toBe(3);
  });
});
