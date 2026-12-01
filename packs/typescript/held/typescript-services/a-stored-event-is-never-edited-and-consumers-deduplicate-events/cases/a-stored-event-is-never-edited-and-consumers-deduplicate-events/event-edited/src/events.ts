type Database = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };

export async function correctEvent(database: Database, eventId: string, invoiceId: string): Promise<void> {
  await database.execute('UPDATE events SET invoice_id = $2 WHERE id = $1', [eventId, invoiceId]);
}
