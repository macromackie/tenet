export interface KeyRecord {
  readonly id: string;
  readonly secret: string;
}

export function revoke({ id }: KeyRecord, log: (message: string, fields: Record<string, string>) => void): void {
  log('key revoked', { id });

  throw new Error(`key ${id} is revoked`);
}
