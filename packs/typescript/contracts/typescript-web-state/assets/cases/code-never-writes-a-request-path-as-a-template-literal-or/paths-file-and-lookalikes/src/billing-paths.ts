export function invoicePath({ id }: { readonly id: string }): string {
  return `/api/invoices/${id}`;
}
