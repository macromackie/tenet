import { Pool } from 'pg';

export const pool = new Pool();

export async function findInvoice(id: string): Promise<unknown> {
  const result = await pool.query('SELECT id, total FROM invoices WHERE id = $1', [id]);

  return result.rows[0];
}
