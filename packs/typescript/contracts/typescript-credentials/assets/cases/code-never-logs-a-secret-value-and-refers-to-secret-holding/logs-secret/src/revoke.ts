export interface KeyRecord {
  readonly id: string;
  readonly secret: string;
}

export function revoke(record: KeyRecord, log: (message: string) => void): void {
  log(`key revoked: ${record.id} ${record.secret}`);
}
