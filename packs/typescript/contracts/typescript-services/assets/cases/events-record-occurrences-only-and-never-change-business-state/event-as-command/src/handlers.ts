type Event = { id: string; invoiceId: string; total: number; type: 'invoice.set-total' };
type Database = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };

export async function onSetTotal(database: Database, event: Event): Promise<void> {
  await database.execute('UPDATE invoices SET total = $2 WHERE id = $1', [event.invoiceId, event.total]);
}
