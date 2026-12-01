import type { Pool } from 'pg';
import { findInvoice } from './store/invoices.ts';

export async function totalOf(pool: Pool, id: string): Promise<number> {
  return (await findInvoice(pool, id))?.total ?? 0;
}
