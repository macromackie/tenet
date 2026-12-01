export function checkInvoice(value: unknown): { id: string; total: number } {
  if (typeof value !== 'object' || value === null) {
    throw new Error('invoice must be an object');
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || typeof record.total !== 'number') {
    throw new Error('invoice fields are wrong');
  }
  return { id: record.id, total: record.total };
}
