type Database = { readonly query: (input: { text: string; values: readonly unknown[] }) => Promise<readonly unknown[]> };

export async function listInvoices({ accountId, database, limit }: { accountId: string; database: Database; limit: number }): Promise<readonly unknown[]> {
  return database.query({ text: 'SELECT id, total FROM invoices WHERE account_id = $1 ORDER BY id LIMIT $2', values: [accountId, limit] });
}
