#!/usr/bin/env node
import { readFileSync } from 'node:fs';

function main(): void {
  const text = readFileSync(process.argv[2] ?? 'README.md', 'utf-8');

  process.stdout.write(`${text.split('\n').length}\n`);
}

main();
