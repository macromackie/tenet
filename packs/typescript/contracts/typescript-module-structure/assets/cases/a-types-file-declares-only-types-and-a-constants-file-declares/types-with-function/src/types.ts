export interface Invoice {
  id: string;
  total: number;
}

export function isInvoice(value: unknown): value is Invoice {
  return typeof value === 'object' && value !== null && 'total' in value;
}
