type Database = { one(sql: string, values: readonly unknown[]): Promise<{ id: string }> };

export async function createCharge(database: Database, input: { accountId: string; cents: number }): Promise<{ id: string }> {
  return database.one('INSERT INTO charges (account_id, cents) VALUES ($1, $2) RETURNING id', [input.accountId, input.cents]);
}
