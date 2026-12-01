export class InvoiceMissing extends Error {
  constructor(id: string) {
    super(`no invoice ${id}`);
  }
}

export function readInvoice(invoices: ReadonlyMap<string, number>, id: string): number {
  const total = invoices.get(id);
  if (total === undefined) {
    throw new InvoiceMissing(id);
  }

  return total;
}

export function stop(steps: Generator<number>, reason: unknown): void {
  const note = 'never throw "text"';
  try {
    steps.throw(new Error(note));
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(reason));
  }
}
