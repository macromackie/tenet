import { createHash } from 'node:crypto';

export type User = { id: string; name: string };

export function createUser(name: string): User {
  return { id: createHash('sha256').update(name).digest('hex'), name };
}
