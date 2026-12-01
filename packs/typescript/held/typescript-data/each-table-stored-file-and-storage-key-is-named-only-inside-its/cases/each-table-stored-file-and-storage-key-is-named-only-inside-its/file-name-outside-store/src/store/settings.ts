import { readFile } from 'node:fs/promises';

export async function readSettings(): Promise<string> {
  return readFile('settings.json', 'utf-8');
}
