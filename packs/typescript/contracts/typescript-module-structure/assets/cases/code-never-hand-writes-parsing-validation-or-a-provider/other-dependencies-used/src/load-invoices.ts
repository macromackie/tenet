import Papa from 'papaparse';
import * as v from 'valibot';

const row = v.object({ id: v.string(), total: v.pipe(v.string(), v.transform(Number)) });

export function loadInvoices(text: string) {
  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
  return v.parse(v.array(row), parsed.data);
}
