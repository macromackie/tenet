import { sql } from './sql.ts';

export function byOwner(owner: string): unknown {
  return sql`SELECT id, total FROM invoices WHERE owner = ${owner}`;
}

export function describe(count: number): string {
  return `Selected ${count} rows from the table`;
}
