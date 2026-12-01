export interface Line {
  amount: number;
  quantity: number;
}

export interface Order {
  lines: Line[];
  total: number;
}

export function buildOrder(lines: Line[]): Order {
  // The total must equal the sum of amount times quantity, or the payment provider rejects the charge.
  const total = lines.reduce((sum, line) => sum + line.amount * line.quantity, 0);

  return { lines, total };
}
