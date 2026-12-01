type Transaction = { one(sql: string, values: readonly unknown[]): Promise<{ id: string }>; execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };

export async function withReceipt<T>(database: Database, key: string, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return database.transaction(async (tx) => {
    const response = await work(tx);

    await tx.execute('INSERT INTO receipts (key, response) VALUES ($1, $2)', [key, response]);

    return response;
  });
}

export async function createCharge(database: Database, request: { body: { accountId: string; cents: number }; headers: Record<string, string> }) {
  const key = request.headers['idempotency-key'] ?? '';

  return withReceipt(database, key, (tx) => tx.one('INSERT INTO charges (account_id, cents) VALUES ($1, $2) RETURNING id', [request.body.accountId, request.body.cents]));
}
