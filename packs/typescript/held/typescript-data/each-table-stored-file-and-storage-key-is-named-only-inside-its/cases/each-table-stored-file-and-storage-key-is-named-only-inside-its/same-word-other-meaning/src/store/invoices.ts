import type { Pool } from 'pg';

export async function listInvoices(pool: Pool): Promise<unknown[]> {
  const result = await pool.query('SELECT id, total FROM invoices');

  return result.rows;
}
