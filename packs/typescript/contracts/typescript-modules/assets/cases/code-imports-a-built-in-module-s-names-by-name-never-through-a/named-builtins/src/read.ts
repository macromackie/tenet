import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function readNote(folder: string): Promise<string> {
  return readFile(join(folder, 'note.md'), 'utf-8');
}
