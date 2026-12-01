import type { Pool } from 'pg';

export async function countInvoices(pool: Pool): Promise<number> {
  const result = await pool.query('SELECT count(*) AS n FROM invoices');

  return Number(result.rows[0].n);
}
