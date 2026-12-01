// Build the monthly report.
import { readFile } from 'node:fs/promises';
import { readPrice } from './price.ts';

export async function readReport(file: string): Promise<string> {
  return `${readPrice(1)} ${await readFile(file, 'utf-8')}`;
}
