import { createHash, randomBytes } from 'node:crypto';

export interface StoredKey {
  readonly expiresAt: number;
  readonly hash: string;
  readonly ownerId: string;
  readonly scope: string;
}

export const table = new Map<string, StoredKey>();

export function issueKey({ ownerId, scope }: { ownerId: string; scope: string }): { id: string; secret: string } {
  const id = randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('hex');

  table.set(id, { expiresAt: Date.now() + 86_400_000, hash: createHash('sha256').update(secret).digest('hex'), ownerId, scope });

  return { id, secret };
}

export function describeKey(id: string): { ownerId: string; scope: string } | undefined {
  const stored = table.get(id);

  return stored === undefined ? undefined : { ownerId: stored.ownerId, scope: stored.scope };
}
