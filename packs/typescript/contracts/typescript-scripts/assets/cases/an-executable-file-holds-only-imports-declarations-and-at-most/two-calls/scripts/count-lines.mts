#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

const ENCODING = 'utf-8';

async function main(): Promise<void> {
  const [file = 'README.md'] = process.argv.slice(2);
  const text = await readFile(file, ENCODING);

  process.stdout.write(`${text.split('\n').length}\n`);
}

await main();

console.log('done');
