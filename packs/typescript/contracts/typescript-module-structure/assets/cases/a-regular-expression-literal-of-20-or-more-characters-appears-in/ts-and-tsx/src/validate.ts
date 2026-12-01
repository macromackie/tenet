export const isInvoiceId = (value: string): boolean => /^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u.test(value);
