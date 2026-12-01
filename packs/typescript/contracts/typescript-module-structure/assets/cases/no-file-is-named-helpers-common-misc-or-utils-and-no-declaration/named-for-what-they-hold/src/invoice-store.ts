export class InvoiceStore {
  readonly totals = new Map<string, number>();
}

export function readInvoiceTotal(store: InvoiceStore, id: string): number {
  return store.totals.get(id) ?? 0;
}
