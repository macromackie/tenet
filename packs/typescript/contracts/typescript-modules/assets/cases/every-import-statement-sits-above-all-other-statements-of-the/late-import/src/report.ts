import { readFile } from 'node:fs/promises';

const ENCODING = 'utf-8';

import { readPrice } from './price.ts';

export async function readReport(file: string): Promise<string> {
  return `${readPrice(1)} ${await readFile(file, ENCODING)}`;
}
