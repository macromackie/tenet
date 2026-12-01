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

const isLive = (record: KeyRecord, now: number): boolean => !record.revoked && record.expiresAt > now;

export function authenticate({ keys, owners, hash, now }: { keys: Map<string, KeyRecord>; owners: Map<string, Owner>; hash: string; now: number }): Owner {
  const record = keys.get(hash);
  const owner = record === undefined ? undefined : owners.get(record.ownerId);

  if (record !== undefined && owner?.active === true && isLive(record, now)) {
    return owner;
  }

  throw new Unauthenticated('invalid key');
}
