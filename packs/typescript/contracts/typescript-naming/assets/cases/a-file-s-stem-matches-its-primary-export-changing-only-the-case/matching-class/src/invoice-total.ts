export type InvoiceTotalInput = { readonly lines: readonly number[] };

export class InvoiceTotal {
  readonly count: number;

  constructor({ lines }: InvoiceTotalInput) {
    this.count = lines.length;
  }
}
