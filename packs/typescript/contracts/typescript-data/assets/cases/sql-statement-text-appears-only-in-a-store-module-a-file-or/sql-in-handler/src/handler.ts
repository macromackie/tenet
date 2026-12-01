import type { Pool } from 'pg';

export async function handle(pool: Pool, id: string): Promise<number> {
  const result = await pool.query('SELECT id, total FROM invoices WHERE id = $1', [id]);

  return result.rows[0].total;
}
