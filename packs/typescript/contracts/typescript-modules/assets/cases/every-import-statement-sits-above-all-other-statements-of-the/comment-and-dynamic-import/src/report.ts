import { readFile } from 'node:fs/promises';
// Prices come from the billing module.
import { readPrice } from './price.ts';

export async function readReport(file: string): Promise<string> {
  const { EXTRA } = await import('./extra.ts');

  return `${readPrice(EXTRA)} ${await readFile(file, 'utf-8')}`;
}
