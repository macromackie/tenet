import { sendReceipt } from './notify.ts';

type Transaction = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };

export async function placeOrder(database: Database, order: { email: string; id: string }): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.execute("INSERT INTO orders (id, status) VALUES ($1, 'placed')", [order.id]);

    await sendReceipt(order.email, order.id);
  });
}
