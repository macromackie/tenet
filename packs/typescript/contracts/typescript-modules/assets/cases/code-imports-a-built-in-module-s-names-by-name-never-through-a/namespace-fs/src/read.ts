import * as fs from 'fs';

export function hasNote(file: string): boolean {
  return fs.existsSync(file);
}
