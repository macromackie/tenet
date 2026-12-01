type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

export async function saveInvoice(database: Database, invoice: { id: string; lines: string[]; revision: number }): Promise<boolean> {
  const { rowCount } = await database.execute('UPDATE invoices SET revision = revision + 1 WHERE id = $1 AND revision = $2', [invoice.id, invoice.revision]);

  if (rowCount !== 1) {
    return false;
  }

  await database.execute('DELETE FROM invoice_lines WHERE invoice_id = $1', [invoice.id]);

  for (const line of invoice.lines) {
    await database.execute('INSERT INTO invoice_lines (invoice_id, text) VALUES ($1, $2)', [invoice.id, line]);
  }

  return true;
}
