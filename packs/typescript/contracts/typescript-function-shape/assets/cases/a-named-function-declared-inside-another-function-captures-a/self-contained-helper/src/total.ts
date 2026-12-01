export function readLabel(lines: readonly number[]): string {
  function formatCents(cents: number): string {
    return (cents / 100).toFixed(2);
  }

  return lines.map((cents) => formatCents(cents)).join(', ');
}
