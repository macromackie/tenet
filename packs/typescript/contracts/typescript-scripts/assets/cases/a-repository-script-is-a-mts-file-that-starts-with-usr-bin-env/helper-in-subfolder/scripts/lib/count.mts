import { readFile } from 'node:fs/promises';

export async function countLines(file: string): Promise<number> {
  return (await readFile(file, 'utf-8')).split('\n').length;
}
