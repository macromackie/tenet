export const HELP = 'add // eslint-disable-next-line to silence a rule';

export function printReport(lines: readonly string[]): void {
  /* oxlint-disable-next-line no-console -- prints the report for the operator */
  console.log(lines.join('\n'));
}
