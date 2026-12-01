import { readFileSync } from 'node:fs';

const secretPath = process.argv.find((argument) => argument.startsWith('--token-file='))?.slice('--token-file='.length);
const token = readFileSync(secretPath ?? 0, 'utf-8').trim();

console.log(`token ready, ${token === '' ? 'empty' : 'set'}`);
