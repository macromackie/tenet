#!/usr/bin/env node
import { readReport } from '../src/report.ts';

async function main(): Promise<void> {
  process.stdout.write(`${readReport(process.argv.slice(2))}\n`);
}

await main();
