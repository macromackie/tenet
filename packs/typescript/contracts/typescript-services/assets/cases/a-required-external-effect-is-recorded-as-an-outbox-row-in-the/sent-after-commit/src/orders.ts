type Transaction = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };
type Payments = { capture(orderId: string): Promise<void> };

export async function placeOrder(database: Database, payments: Payments, order: { id: string }): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.execute("INSERT INTO orders (id, status) VALUES ($1, 'placed')", [order.id]);
  });

  await payments.capture(order.id);
}
