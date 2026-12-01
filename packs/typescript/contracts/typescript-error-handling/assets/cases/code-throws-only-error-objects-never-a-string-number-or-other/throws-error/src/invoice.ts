export function readInvoice(invoices: ReadonlyMap<string, number>, id: string): number {
  const total = invoices.get(id);
  if (total === undefined) {
    throw new Error(`no invoice ${id}`);
  }

  return total;
}
