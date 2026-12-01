import { randomUUID } from 'node:crypto';

export type Invoice = { id: string; total: number };

/** A new invoice, with a random id. */
export function createInvoice(total: number): Invoice {
  return { id: randomUUID(), total };
}
