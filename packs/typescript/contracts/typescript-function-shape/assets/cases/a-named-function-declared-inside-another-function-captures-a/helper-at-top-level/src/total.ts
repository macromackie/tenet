function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function readLabel(lines: readonly number[]): string {
  return lines.map((cents) => formatCents(cents)).join(', ');
}
