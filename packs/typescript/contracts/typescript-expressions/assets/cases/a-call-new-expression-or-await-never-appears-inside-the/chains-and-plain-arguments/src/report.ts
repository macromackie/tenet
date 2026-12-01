export function report(order: { id: string; lines: number[] }, prefix: string): string {
  const parts = order.id.trim().split('-');
  const label = prefix.toUpperCase();

  return format(label, order.id, [1, 2], { lines: order.lines }, (parts.length + 1) * 2);
}

declare function format(...parts: unknown[]): string;
