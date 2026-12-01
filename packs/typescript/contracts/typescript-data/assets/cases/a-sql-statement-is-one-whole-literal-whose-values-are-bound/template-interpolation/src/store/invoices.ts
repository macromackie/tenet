import type { Pool } from 'pg';

export async function listInvoices(pool: Pool, owner: string): Promise<unknown[]> {
  const result = await pool.query(`SELECT id, total FROM invoices WHERE owner = '${owner}'`);

  return result.rows;
}
