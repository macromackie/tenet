import type { KEYS } from './constants.ts';

export type InvoiceKey = (typeof KEYS)[number];

export type Reader = (id: string) => Promise<Record<InvoiceKey, string>>;

export interface Store {
  read: Reader;
}
