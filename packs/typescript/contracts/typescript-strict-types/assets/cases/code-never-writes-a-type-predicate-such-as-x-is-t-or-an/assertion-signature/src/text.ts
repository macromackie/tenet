export function assertText(value: unknown): asserts value is string {
  if (typeof value !== 'string') {
    throw new Error('not text');
  }
}
