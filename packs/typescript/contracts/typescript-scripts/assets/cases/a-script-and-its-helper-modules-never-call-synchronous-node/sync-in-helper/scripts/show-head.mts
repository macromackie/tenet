#!/usr/bin/env node
import { readHead } from './lib/git.mts';

async function main(): Promise<void> {
  process.stdout.write(`${readHead()}\n`);
}

await main();
