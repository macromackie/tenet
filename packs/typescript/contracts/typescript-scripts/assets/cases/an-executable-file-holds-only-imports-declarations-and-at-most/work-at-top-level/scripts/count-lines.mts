#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

const [file = 'README.md'] = process.argv.slice(2);
const text = await readFile(file, 'utf-8');

process.stdout.write(`${text.split('\n').length}\n`);
