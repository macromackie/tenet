export interface KeyRecord {
  readonly id: string;
  readonly secretHash: string;
}

export function revoke(record: KeyRecord, log: (message: string, fields: Record<string, string>) => void): void {
  log('key revoked', { keyId: record.id });

  if (record.secretHash === '') {
    throw new Error(`key ${record.id} has no secret`);
  }
}
