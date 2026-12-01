import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? '';

if (file === '') {
  console.log('usage: show FILE');
  process.exitCode = 2;
} else {
  console.log(readFileSync(file, 'utf-8'));
}
