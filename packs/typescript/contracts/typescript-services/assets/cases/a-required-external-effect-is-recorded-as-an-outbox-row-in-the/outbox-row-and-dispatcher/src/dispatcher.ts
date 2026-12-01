type Row = { id: number; payload: string; topic: string };
type Database = {
  execute(sql: string, values: readonly unknown[]): Promise<unknown>;
  rows(sql: string, values: readonly unknown[]): Promise<Row[]>;
};

export async function dispatchOutbox(database: Database, send: (topic: string, payload: string) => Promise<void>): Promise<void> {
  for (const row of await database.rows('SELECT id, topic, payload FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 50', [])) {
    await send(row.topic, row.payload);
    await database.execute('UPDATE outbox SET sent_at = now() WHERE id = $1', [row.id]);
  }
}
