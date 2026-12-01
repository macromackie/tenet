type InvoiceInput = { readonly customer: string; readonly cents: number; readonly currency: string; readonly due: Date };

export function describeInvoice({ cents, currency, customer, due }: InvoiceInput): string {
  return `${customer}: ${cents} ${currency} by ${due.toISOString()}`;
}
