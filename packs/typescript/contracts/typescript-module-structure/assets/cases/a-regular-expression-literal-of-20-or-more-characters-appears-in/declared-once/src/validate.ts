import { INVOICE_ID } from './patterns.ts';

export function isInvoiceId(value: string): boolean {
  return INVOICE_ID.test(value);
}
