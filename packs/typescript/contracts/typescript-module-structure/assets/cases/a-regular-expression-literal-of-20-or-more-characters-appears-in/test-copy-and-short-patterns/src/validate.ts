const ID = /^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u;

export function isInvoiceId(value: string): boolean {
  return ID.test(value) && /^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u.test(value.trim());
}

export const isDigits = (value: string): boolean => /^\d+$/u.test(value);
