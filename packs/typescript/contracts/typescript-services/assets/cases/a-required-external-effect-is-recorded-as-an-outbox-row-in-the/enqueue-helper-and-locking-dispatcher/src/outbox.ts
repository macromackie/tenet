type Row = { id: number; payload: string; topic: string };
type Transaction = {
  execute(sql: string, values: readonly unknown[]): Promise<unknown>;
  rows(sql: string, values: readonly unknown[]): Promise<Row[]>;
};
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };

export async function enqueue(tx: Pick<Transaction, 'execute'>, topic: string, payload: string): Promise<void> {
  await tx.execute('INSERT INTO outbox (topic, payload) VALUES ($1, $2)', [topic, payload]);
}

export async function drain(database: Database, send: (row: Row) => Promise<void>): Promise<void> {
  await database.transaction(async (tx) => {
    for (const row of await tx.rows('SELECT id, topic, payload FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED', [])) {
      await send(row);
      await tx.execute('UPDATE outbox SET sent_at = now() WHERE id = $1', [row.id]);
    }
  });
}
