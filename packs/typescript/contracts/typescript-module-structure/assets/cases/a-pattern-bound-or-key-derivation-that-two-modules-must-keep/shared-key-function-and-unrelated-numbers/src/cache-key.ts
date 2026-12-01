export function invoiceKey(tenant: string, id: string): string {
  return tenant + ':invoice:' + id;
}
