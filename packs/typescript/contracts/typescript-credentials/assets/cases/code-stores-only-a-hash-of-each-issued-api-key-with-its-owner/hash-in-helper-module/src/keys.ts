import { randomBytes } from 'node:crypto';
import { hashKey } from './hash-key.ts';

export interface KeyRecord {
  readonly digest: string;
  readonly expires: Date;
  readonly owner: string;
  readonly permissions: readonly string[];
}

export const records: KeyRecord[] = [];

export function create(owner: string, permissions: readonly string[]): { readonly token: string } {
  const token = randomBytes(24).toString('base64url');

  records.push({ digest: hashKey(token), expires: new Date(Date.now() + 7 * 86_400_000), owner, permissions });

  return { token };
}
