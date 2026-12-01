export interface Order {
  customer: string;
  amount: number;
}

export interface Refund {
  customer: string;
  amount: number;
}

export interface Summary {
  count: number;
  customers: { customer: string; amount: number }[];
  largest: { customer: string; amount: number } | null;
}
