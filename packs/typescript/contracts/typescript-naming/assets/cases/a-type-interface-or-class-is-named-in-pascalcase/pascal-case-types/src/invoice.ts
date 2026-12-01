export type InvoiceTotal = { readonly cents: number };

export interface InvoiceStore {
  readonly totals: readonly InvoiceTotal[];
}

export class HttpInvoiceStore implements InvoiceStore {
  readonly totals: readonly InvoiceTotal[] = [];
}
