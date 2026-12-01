type Event = { id: string; invoiceId: string; type: string };
type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

export async function record(database: Database, event: Event): Promise<void> {
  await database.execute('INSERT INTO events (id, invoice_id, type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [event.id, event.invoiceId, event.type]);
}

export async function consume(database: Database, event: Event, apply: (event: Event) => Promise<void>): Promise<void> {
  const { rowCount } = await database.execute('INSERT INTO consumed_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING', [event.id]);

  if (rowCount === 1) {
    await apply(event);
  }
}
