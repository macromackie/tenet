import type { Pool } from 'pg';

export type Invoice = { id: string; total: number };

export async function findInvoice(pool: Pool, id: string): Promise<Invoice | undefined> {
  const result = await pool.query('SELECT id, total FROM invoices WHERE id = $1', [id]);

  return result.rows[0];
}
