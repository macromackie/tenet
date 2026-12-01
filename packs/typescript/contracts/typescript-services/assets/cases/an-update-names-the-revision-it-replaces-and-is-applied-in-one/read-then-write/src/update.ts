type Database = {
  execute(sql: string, values: readonly unknown[]): Promise<unknown>;
  one(sql: string, values: readonly unknown[]): Promise<{ revision: number }>;
};
type Outcome = { kind: 'conflict' } | { kind: 'saved' };

export async function updateDocument(database: Database, input: { body: string; id: string; revision: number }): Promise<Outcome> {
  const current = await database.one('SELECT revision FROM documents WHERE id = $1', [input.id]);

  if (current.revision !== input.revision) {
    return { kind: 'conflict' };
  }

  await database.execute('UPDATE documents SET body = $2, revision = revision + 1 WHERE id = $1', [input.id, input.body]);

  return { kind: 'saved' };
}
