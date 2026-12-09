export interface Invoice {
  id: string;
  total: number;
}

export type InvoiceId = Invoice['id'];
