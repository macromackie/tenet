import type { Pool } from 'pg';

export async function removeInvoice(pool: Pool, id: string): Promise<void> {
  await pool.query('DELETE FROM invoices WHERE id = $1', [id]);
}
