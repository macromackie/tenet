type Database = { readonly query: (input: { text: string; values: readonly unknown[] }) => Promise<readonly unknown[]> };

const SCOPED_INVOICES = 'SELECT id, total FROM invoices WHERE account_id = $1';

export async function listInvoices({ accountId, database, limit }: { accountId: string; database: Database; limit: number }): Promise<readonly unknown[]> {
  return database.query({ text: `${SCOPED_INVOICES} ORDER BY id LIMIT $2`, values: [accountId, limit] });
}
