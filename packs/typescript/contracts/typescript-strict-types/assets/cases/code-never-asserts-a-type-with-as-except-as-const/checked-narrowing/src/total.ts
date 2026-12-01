export function readTotal(value: unknown): number {
  if (typeof value === 'object' && value !== null && 'total' in value && typeof value.total === 'number') {
    return value.total;
  }

  throw new Error('the value is not an invoice');
}
