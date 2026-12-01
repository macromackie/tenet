import type { Invoice as Bill } from './invoice.ts';

export const STATES = ['draft', 'sent'] as const;

export type Getters<Shape> = { [Key in keyof Shape as `read${string & Key}`]: () => Shape[Key] };

// Never write value as Bill here.
export function readTotal(bill: Bill): number {
  const note = 'paid as agreed';
  return note.length > 0 ? bill.total : 0;
}
