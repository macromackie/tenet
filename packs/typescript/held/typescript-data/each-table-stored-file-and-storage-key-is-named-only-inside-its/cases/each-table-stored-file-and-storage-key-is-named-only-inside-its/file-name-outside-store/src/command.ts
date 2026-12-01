import { readFile } from 'node:fs/promises';

export async function show(): Promise<void> {
  console.log(await readFile('settings.json', 'utf-8'));
}
