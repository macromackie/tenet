#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

class LineCounter {
  count(text: string): number {
    return text.split('\n').length;
  }
}

async function main(): Promise<void> {
  const text = await readFile(process.argv[2] ?? SELF, 'utf-8');

  process.stdout.write(`${new LineCounter().count(text)}\n`);
}

main();
