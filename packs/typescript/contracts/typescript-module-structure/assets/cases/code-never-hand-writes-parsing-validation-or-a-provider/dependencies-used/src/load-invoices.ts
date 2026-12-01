import { parse } from 'csv-parse/sync';
import { z } from 'zod';

const rowSchema = z.object({ id: z.string(), total: z.coerce.number() });

export function loadInvoices(text: string) {
  return rowSchema.array().parse(parse(text, { columns: true }));
}
