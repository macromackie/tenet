export class InvoiceReader {
  read(id: string): string {
    return 'invoice-' + id;
  }
}

export class InvoiceWriter {
  write(id: string): string {
    return 'saved-' + id;
  }
}
