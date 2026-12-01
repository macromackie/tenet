export interface KeyRecord {
  readonly expiresAt: number;
  readonly ownerId: string;
  readonly revoked: boolean;
}

export interface Owner {
  readonly active: boolean;
  readonly id: string;
}

export class Unauthenticated extends Error {}

export function authenticate({ keys, owners, hash, now }: { keys: Map<string, KeyRecord>; owners: Map<string, Owner>; hash: string; now: number }): Owner {
  const record = keys.get(hash);

  if (record === undefined || record.revoked || record.expiresAt <= now) {
    throw new Unauthenticated('invalid key');
  }

  const owner = owners.get(record.ownerId);

  if (owner === undefined || !owner.active) {
    throw new Unauthenticated('invalid key');
  }

  return owner;
}
