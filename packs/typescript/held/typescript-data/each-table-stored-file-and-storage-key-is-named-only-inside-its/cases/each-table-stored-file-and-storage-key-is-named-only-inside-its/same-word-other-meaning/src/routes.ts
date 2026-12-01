import type { Pool } from 'pg';
import { listInvoices } from './store/invoices.ts';

export const ROUTE = '/invoices';
export const TITLE = 'Your invoices';

export async function invoices(pool: Pool): Promise<unknown[]> {
  return listInvoices(pool);
}
