import { createHash } from 'node:crypto';

/** The id of the invoice a feed row imports; a retry of the import yields the same id. */
export function importedId(feed: string, externalId: string): string {
  return createHash('sha256').update(`${feed}:${externalId}`).digest('hex');
}

export function upsertSql(): string {
  return 'INSERT INTO invoices (id, total) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET total = $2';
}
