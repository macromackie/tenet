type Transaction = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };

export async function placeOrder(database: Database, order: { id: string }): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.execute("INSERT INTO orders (id, status) VALUES ($1, 'placed')", [order.id]);
    await tx.execute("INSERT INTO outbox (topic, payload) VALUES ('payment.capture', $1)", [order.id]);
  });
}
