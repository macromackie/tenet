#!/usr/bin/env node
import { promises } from 'node:fs';

async function main(): Promise<void> {
  const text = await promises.readFile(process.argv[2] ?? 'README.md', 'utf-8');

  process.stdout.write(`${text.split('\n').length}\n`);
}

await main();
