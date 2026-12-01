function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function formatLine(label: string, amount: number): string {
  return label + ': ' + roundCents(amount).toFixed(2);
}

class Receipt {
  constructor(private readonly lines: string[]) {}

  render(): string {
    return this.lines.join('\n');
  }
}

export function renderReceipt(items: [string, number][]): string {
  return new Receipt(items.map(([label, amount]) => formatLine(label, amount))).render();
}
