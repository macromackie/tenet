type Transaction = {
  execute(sql: string, values: readonly unknown[]): Promise<unknown>;
  one(sql: string, values: readonly unknown[]): Promise<{ revision: number }>;
};
type Database = {
  /** Commits when the callback returns and rolls back when it throws. */
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
};

export async function saveInvoice(database: Database, invoice: { id: string; lines: string[]; revision: number }): Promise<void> {
  await database.transaction(async (tx) => {
    const stored = await tx.one('SELECT revision FROM invoices WHERE id = $1 FOR UPDATE', [invoice.id]);

    if (stored.revision !== invoice.revision) {
      throw new Error(`invoice ${invoice.id} changed`);
    }

    await tx.execute('UPDATE invoices SET revision = $2 WHERE id = $1', [invoice.id, invoice.revision + 1]);
    await tx.execute('DELETE FROM invoice_lines WHERE invoice_id = $1', [invoice.id]);

    await Promise.all(invoice.lines.map((text) => tx.execute('INSERT INTO invoice_lines (invoice_id, text) VALUES ($1, $2)', [invoice.id, text])));
  });
}
