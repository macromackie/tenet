import { Pool } from 'pg';

const client = new Pool();

export async function searchInvoices(query: string): Promise<unknown[]> {
  const result = await client.query('SELECT id, total FROM invoices WHERE title ILIKE $1', [`%${query}%`]);

  return result.rows;
}
