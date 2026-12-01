import { readFile } from 'node:fs/promises';
import './setup.ts';
import type { readPrice } from './price.ts';
export * from './price.ts';

// The old code imported './price' here.
export async function readLabel(format: typeof readPrice): Promise<string> {
  const module = await import('./price.ts');
  const text = await readFile(new URL('./data.json', import.meta.url), 'utf-8');
  return format(module.readPrice(text.length));
}
