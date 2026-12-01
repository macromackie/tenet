type Transaction = { execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };
type Webhook = { post(url: string, body: string): Promise<void> };

function describe(id: string): string {
  return `order ${id} placed`;
}

export async function placeOrder(database: Database, webhook: Webhook, id: string): Promise<string> {
  const message = await database.transaction(async (tx) => {
    await tx.execute("INSERT INTO orders (id, status) VALUES ($1, 'placed')", [id]);

    return describe(id);
  });

  void webhook.post('https://hooks.example.test/orders', message).catch(() => undefined);

  return message;
}
