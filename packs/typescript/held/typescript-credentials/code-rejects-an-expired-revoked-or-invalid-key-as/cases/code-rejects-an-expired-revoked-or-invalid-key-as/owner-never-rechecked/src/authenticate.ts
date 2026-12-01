export interface KeyRecord {
  readonly expiresAt: number;
  readonly ownerId: string;
  readonly revoked: boolean;
}

export class Unauthenticated extends Error {}

export function authenticate({ keys, hash, now }: { keys: Map<string, KeyRecord>; hash: string; now: number }): string {
  const record = keys.get(hash);

  if (record === undefined || record.revoked || record.expiresAt <= now) {
    throw new Unauthenticated('invalid key');
  }

  return record.ownerId;
}
