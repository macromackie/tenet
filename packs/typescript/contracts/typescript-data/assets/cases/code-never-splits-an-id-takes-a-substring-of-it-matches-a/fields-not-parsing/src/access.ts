export type Invoice = { id: string; tenantId: string };

export function sameTenant(invoice: Invoice, tenantId: string): boolean {
  return invoice.tenantId === tenantId;
}

export function find(invoices: Map<string, Invoice>, id: string): Invoice | undefined {
  return invoices.get(id);
}
