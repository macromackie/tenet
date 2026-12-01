type Transaction = { one(sql: string, values: readonly unknown[]): Promise<{ id: string }> };
type Database = {
  execute(sql: string, values: readonly unknown[]): Promise<unknown>;
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
};

export async function createCharge(database: Database, input: { accountId: string; cents: number; idempotencyKey: string }): Promise<{ id: string }> {
  const charge = await database.transaction((tx) => tx.one('INSERT INTO charges (account_id, cents) VALUES ($1, $2) RETURNING id', [input.accountId, input.cents]));

  await database.execute('INSERT INTO receipts (key, response) VALUES ($1, $2)', [input.idempotencyKey, charge]);

  return charge;
}
