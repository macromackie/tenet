export function lineTotal(line: { price: number; quantity: number }): number {
  return line.price * line.quantity;
}

export function invoiceTotal(lines: { price: number; quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + lineTotal(line), 0);
}
