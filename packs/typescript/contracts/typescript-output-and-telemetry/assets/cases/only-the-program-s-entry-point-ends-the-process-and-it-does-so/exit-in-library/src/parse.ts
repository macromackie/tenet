import { EXIT } from './exit-codes.ts';

export function parseCount(text: string): number {
  const count = Number(text);

  if (!Number.isInteger(count)) {
    process.exit(EXIT.failure);
  }

  return count;
}
