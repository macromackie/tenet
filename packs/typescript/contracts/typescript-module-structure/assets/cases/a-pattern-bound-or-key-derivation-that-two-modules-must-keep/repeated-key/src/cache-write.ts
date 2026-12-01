export function writeInvoice(cache: Map<string, string>, tenant: string, id: string, value: string): void {
  cache.set(tenant + ':invoice:' + id, value);
}
