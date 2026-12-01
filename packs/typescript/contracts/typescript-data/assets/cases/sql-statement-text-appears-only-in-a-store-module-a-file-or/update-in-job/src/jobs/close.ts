import type { Pool } from 'pg';

export async function close(pool: Pool, id: string): Promise<void> {
  await pool.query(`UPDATE invoices SET paid = true WHERE id = $1`, [id]);
}
