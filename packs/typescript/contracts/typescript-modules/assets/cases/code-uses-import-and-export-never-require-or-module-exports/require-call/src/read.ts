const fs = require('node:fs');

export function readText(path: string): string {
  return fs.readFileSync(path, 'utf-8');
}
