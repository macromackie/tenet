export class InvoiceStore {
  private readonly invoices = new Map<string, number>();

  save(id: string, total: number): void {
    this.invoices.set(id, total);
  }
}
