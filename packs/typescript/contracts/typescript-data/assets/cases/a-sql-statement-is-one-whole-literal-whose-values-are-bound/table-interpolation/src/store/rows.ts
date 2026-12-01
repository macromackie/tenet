import type { Pool } from 'pg';

export async function markPaid(pool: Pool, table: string, id: string): Promise<void> {
  await pool.query(`UPDATE ${table} SET paid = true WHERE id = $1`, [id]);
}
