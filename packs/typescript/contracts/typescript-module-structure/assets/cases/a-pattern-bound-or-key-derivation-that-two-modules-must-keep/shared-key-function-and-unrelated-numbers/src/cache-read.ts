import { invoiceKey } from './cache-key.ts';

export function readInvoice(cache: Map<string, string>, tenant: string, id: string): string | undefined {
  return cache.get(invoiceKey(tenant, id));
}
