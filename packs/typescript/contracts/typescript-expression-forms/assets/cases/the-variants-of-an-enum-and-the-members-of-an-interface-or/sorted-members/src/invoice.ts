export interface Invoice {
  readonly id: string;
  readonly lines: number;
  total(): number;
}

export type Money = { amount: number; currency: string };

export enum State {
  Draft = 'draft',
  Paid = 'paid',
  Sent = 'sent',
}
