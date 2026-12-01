type Row = { readonly accountId: string; readonly id: string; readonly total: number };
type Database = { readonly query: (input: { text: string; values: readonly unknown[] }) => Promise<readonly Row[]> };

export async function listInvoices({ accountId, database, limit }: { accountId: string; database: Database; limit: number }): Promise<readonly Row[]> {
  const rows = await database.query({ text: 'SELECT account_id AS "accountId", id, total FROM invoices ORDER BY id LIMIT $1', values: [limit] });

  return rows.filter((row) => row.accountId === accountId);
}
