type Transaction = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };
type Database = {
  /** Commits when the callback returns and rolls back when it throws. */
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
};

export class StaleRevision extends Error {}

export async function saveInvoice(database: Database, invoice: { id: string; lines: string[]; revision: number }): Promise<void> {
  await database.transaction(async (tx) => {
    const { rowCount } = await tx.execute('UPDATE invoices SET revision = revision + 1 WHERE id = $1 AND revision = $2', [invoice.id, invoice.revision]);

    if (rowCount !== 1) {
      throw new StaleRevision(invoice.id);
    }

    await tx.execute('DELETE FROM invoice_lines WHERE invoice_id = $1', [invoice.id]);

    for (const line of invoice.lines) {
      await tx.execute('INSERT INTO invoice_lines (invoice_id, text) VALUES ($1, $2)', [invoice.id, line]);
    }
  });
}
