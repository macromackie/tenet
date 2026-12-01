export type Invoice = { id: string };

export function tenantOf(invoice: Invoice): string {
  const [tenant] = invoice.id.split('-');

  return tenant ?? '';
}
