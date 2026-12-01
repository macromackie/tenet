let next = 0;

export type Invoice = { id: string; total: number };

export function createInvoice(total: number): Invoice {
  next += 1;

  return { id: `inv-${Date.now()}-${next}`, total };
}
