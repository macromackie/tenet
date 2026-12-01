export type Invoice = { readonly id: string };

export function readInvoice(value: unknown): Invoice | undefined {
  if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'string') {
    return undefined;
  }

  return { id: value.id };
}
