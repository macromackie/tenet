export type Invoice = { readonly id: string; readonly total: number };

export function isInvoice(value: unknown): value is Invoice {
  return typeof value === 'object' && value !== null && 'id' in value;
}
