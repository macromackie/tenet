export function readInvoice(id: string): string {
  return id;
}

export function* listInvoiceIds(): Generator<string> {
  yield readInvoice('a');
}
