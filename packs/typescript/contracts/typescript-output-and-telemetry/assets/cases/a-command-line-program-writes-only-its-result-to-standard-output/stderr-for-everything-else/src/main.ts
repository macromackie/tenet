import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? '';

if (file === '') {
  console.error('usage: show FILE');
  process.exitCode = 2;
} else {
  console.warn('reading', file);
  process.stderr.write('done\n');
  console.log(readFileSync(file, 'utf-8'));
}
