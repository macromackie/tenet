export function isInvoiceId(value: string): boolean {
  return /^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u.test(value);
}
