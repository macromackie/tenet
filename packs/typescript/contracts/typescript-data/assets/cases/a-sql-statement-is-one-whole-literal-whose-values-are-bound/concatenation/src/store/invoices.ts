import type { Pool } from 'pg';

export async function findInvoice(pool: Pool, id: string): Promise<unknown> {
  const result = await pool.query('SELECT id, total FROM invoices WHERE id = ' + id);

  return result.rows[0];
}
