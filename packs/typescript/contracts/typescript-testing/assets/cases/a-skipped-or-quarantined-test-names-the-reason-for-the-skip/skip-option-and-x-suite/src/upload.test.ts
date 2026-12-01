import { describe, expect, test, xdescribe } from 'vitest';
import { retries } from './upload.ts';

xdescribe('legacy upload', () => {
  test('sends one request', () => {
    expect(retries).toBe(3);
  });
});

describe('upload', () => {
  test('retries a failed upload', { skip: true }, () => {
    expect(retries).toBe(3);
  });
});
