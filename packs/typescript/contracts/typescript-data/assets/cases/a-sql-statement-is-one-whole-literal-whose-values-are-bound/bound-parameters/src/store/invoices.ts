import type { Pool } from 'pg';

export async function listInvoices(pool: Pool, owner: string, state: string): Promise<unknown[]> {
  const result = await pool.query(
    `SELECT id, total
     FROM invoices
     WHERE owner = $1 AND state = $2`,
    [owner, state],
  );

  return result.rows;
}
