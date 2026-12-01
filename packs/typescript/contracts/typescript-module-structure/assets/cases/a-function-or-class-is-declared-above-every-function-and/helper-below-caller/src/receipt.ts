export function renderReceipt(items: [string, number][]): string {
  return items.map(([label, amount]) => formatLine(label, amount)).join('\n');
}

function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function formatLine(label: string, amount: number): string {
  return label + ': ' + roundCents(amount).toFixed(2);
}
