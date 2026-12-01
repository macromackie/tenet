#!/usr/bin/env node
import { countLines } from '../scripts/lib/count.mts';

async function main(): Promise<void> {
  process.stdout.write(`${await countLines(process.argv[2] ?? 'README.md')}\n`);
}

await main();
