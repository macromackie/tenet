type Transaction = { one(sql: string, values: readonly unknown[]): Promise<{ id: string }>; execute(sql: string, values: readonly unknown[]): Promise<unknown> };
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };

export async function createCharge(database: Database, input: { accountId: string; cents: number; idempotencyKey: string }): Promise<{ id: string }> {
  return database.transaction(async (tx) => {
    const charge = await tx.one('INSERT INTO charges (account_id, cents) VALUES ($1, $2) RETURNING id', [input.accountId, input.cents]);

    await tx.execute('INSERT INTO receipts (key, response) VALUES ($1, $2)', [input.idempotencyKey, charge]);

    return charge;
  });
}
