type Invoice = { readonly total: number };

export function readTotal(value: unknown): number {
  return (value as Invoice).total;
}
