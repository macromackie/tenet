type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

export async function updateDocument(database: Database, input: { body: string; id: string }): Promise<void> {
  await database.execute('UPDATE documents SET body = $2, revision = revision + 1 WHERE id = $1', [input.id, input.body]);
}
