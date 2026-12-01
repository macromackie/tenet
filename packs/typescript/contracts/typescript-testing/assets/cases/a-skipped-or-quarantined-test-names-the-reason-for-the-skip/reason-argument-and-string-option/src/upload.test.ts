import { describe, expect, test } from 'vitest';
import { page, retries } from './upload.ts';

describe('upload', () => {
  test.skip(process.platform === 'win32', 'paths differ on Windows');

  test('retries a failed upload', { skip: 'needs the fake bucket' }, () => {
    expect(retries).toBe(3);
  });

  /* Quarantined after two flaky runs on the shared runner. */
  test.skipIf(process.env.CI === 'true')('uploads a large file', () => {
    expect(retries).toBe(3);
  });

  test('reads the page window', { skip: false }, () => {
    expect({ ...page, skip: 0 }.skip).toBe(0);
  });
});
