import type { Totals } from './totals.ts';

export type { Totals };

type Item = { readonly type: string; readonly class: string };

// A class named invoice_store would break the convention.
export const Store = class InvoiceStore {
  readonly label = 'type lower_case = never';
};

export function describe(item: Item, totals: Totals): string {
  const kind = item.type;
  return `${kind} ${item.class} ${totals.cents}`;
}
