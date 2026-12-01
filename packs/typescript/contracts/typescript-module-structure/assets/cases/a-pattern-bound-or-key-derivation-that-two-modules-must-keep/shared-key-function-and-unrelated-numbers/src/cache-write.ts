import { invoiceKey } from './cache-key.ts';

export function writeInvoice(cache: Map<string, string>, tenant: string, id: string, value: string): void {
  cache.set(invoiceKey(tenant, id), value);
}
