export function readTotal(lines: readonly number[], taxRate: number): number {
  return lines.length * taxRate;
}
