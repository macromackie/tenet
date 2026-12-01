import { readFileSync } from 'node:fs';

const file = process.argv[2];

if (file === undefined) {
  process.exit(64);
}

try {
  readFileSync(file, 'utf-8');
} catch {
  process.exit(74);
}
