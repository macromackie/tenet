import { readFile } from 'node:fs/promises';

export async function readPrice(sku: string): Promise<number> {
  return Number(await readFile(`/var/prices/${sku}`, 'utf-8'));
}
