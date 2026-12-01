#!/usr/bin/env node
export function readReport(lines: readonly string[]): string {
  return `${lines.length} lines`;
}

async function main(): Promise<void> {
  process.stdout.write(`${readReport(process.argv.slice(2))}\n`);
}

await main();
