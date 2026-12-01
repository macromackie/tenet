import { Pool } from 'pg';

const pool = new Pool();

export type Invoice = { id: string; total: number };

export async function findInvoice(id: string): Promise<Invoice | undefined> {
  const result = await pool.query('SELECT id, total FROM invoices WHERE id = $1', [id]);

  return result.rows[0];
}

export async function saveInvoice(invoice: Invoice): Promise<void> {
  await pool.query('INSERT INTO invoices (id, total) VALUES ($1, $2)', [invoice.id, invoice.total]);
}
