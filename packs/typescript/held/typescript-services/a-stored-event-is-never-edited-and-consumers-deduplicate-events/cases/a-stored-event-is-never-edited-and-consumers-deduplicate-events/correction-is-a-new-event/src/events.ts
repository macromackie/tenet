type Event = { eventId: string; corrects?: string; invoiceId: string; type: string };
type Database = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };

export async function correct(database: Database, original: Event, eventId: string): Promise<void> {
  await database.execute('INSERT INTO events (id, invoice_id, type, corrects) VALUES ($1, $2, $3, $4)', [eventId, original.invoiceId, 'invoice.corrected', original.eventId]);
}

const handled = new Map<string, true>();

export async function consume(event: Event, apply: (event: Event) => Promise<void>): Promise<void> {
  if (handled.has(event.eventId)) {
    return;
  }

  handled.set(event.eventId, true);

  await apply(event);
}
