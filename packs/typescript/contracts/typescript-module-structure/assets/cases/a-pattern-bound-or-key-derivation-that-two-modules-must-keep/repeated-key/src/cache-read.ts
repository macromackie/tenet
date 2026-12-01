export function readInvoice(cache: Map<string, string>, tenant: string, id: string): string | undefined {
  return cache.get(tenant + ':invoice:' + id);
}
