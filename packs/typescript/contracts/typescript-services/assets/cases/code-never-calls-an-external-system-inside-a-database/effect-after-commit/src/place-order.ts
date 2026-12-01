type Transaction = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };
type Mailer = { send(to: string, subject: string): Promise<void> };

export async function placeOrder(database: Database, mailer: Mailer, order: { email: string; id: string }): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.execute("INSERT INTO orders (id, status) VALUES ($1, 'placed')", [order.id]);
  });

  await mailer.send(order.email, `Order ${order.id} placed`).catch(() => undefined);
}
