import type { Pool } from 'pg';
import { countInvoices } from './store/invoices.ts';

export async function summary(pool: Pool): Promise<string> {
  return `${await countInvoices(pool)} invoices`;
}
