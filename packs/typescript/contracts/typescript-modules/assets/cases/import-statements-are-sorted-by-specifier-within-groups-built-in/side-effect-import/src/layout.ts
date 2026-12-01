import { readFile } from 'node:fs/promises';
import './polyfills.ts';
import { SKIP_LABEL } from './constants.ts';

export async function readLayout(file: string): Promise<string> {
  const text = await readFile(file, 'utf-8');

  return `${SKIP_LABEL}${text}`;
}
