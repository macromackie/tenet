export interface KeyRecord {
  readonly expiresAt: number;
  readonly ownerId: string;
  readonly revoked: boolean;
}

export function authenticate({ keys, hash, now }: { keys: Map<string, KeyRecord>; hash: string; now: number }): string {
  const record = keys.get(hash);

  return record === undefined || record.revoked || record.expiresAt <= now ? 'anonymous' : record.ownerId;
}
