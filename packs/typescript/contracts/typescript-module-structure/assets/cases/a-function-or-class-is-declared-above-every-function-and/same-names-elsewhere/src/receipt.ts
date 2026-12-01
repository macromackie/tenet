const defaults = { formatLine: 'plain', roundCents: 2 };

function writeLine(label: string, amount: number): string {
  const roundCents = Math.round(amount * 100) / 100;
  return label + ': ' + roundCents.toFixed(defaults.roundCents);
}

export function renderReceipt(items: [string, number][]): string {
  return items.map(([label, amount]) => writeLine(label, amount)).join('\n');
}

export function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function formatLine(label: string, amount: number): string {
  return label + ': ' + amount.toFixed(2);
}
