import { readFileSync } from 'node:fs';

const tokenFile = process.argv[2] ?? 'token.txt';
const token = readFileSync(tokenFile, 'utf-8').trim();

console.log(`loaded a token of ${token.length} characters from ${tokenFile}`);
