import { createHash, randomBytes } from 'node:crypto';

export const table = new Map<string, { hash: string; ownerId: string }>();

export function issueKey({ ownerId }: { ownerId: string }): { id: string; secret: string } {
  const id = randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('hex');

  table.set(id, { hash: createHash('sha256').update(secret).digest('hex'), ownerId });

  return { id, secret };
}
