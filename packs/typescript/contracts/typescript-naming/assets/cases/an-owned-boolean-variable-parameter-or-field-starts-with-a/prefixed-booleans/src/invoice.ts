export type Invoice = { readonly hasRefunds: boolean; readonly isPaid: boolean };

export function settle({ invoice, shouldCapture }: { invoice: Invoice; shouldCapture: boolean }): string {
  const includeArchived = false;

  return `${invoice.isPaid} ${shouldCapture} ${includeArchived}`;
}
