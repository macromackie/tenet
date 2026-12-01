type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };
type Outcome = { kind: 'conflict' } | { kind: 'saved' };

export async function updateDocument(database: Database, input: { body: string; id: string; revision: number }): Promise<Outcome> {
  const { rowCount } = await database.execute('UPDATE documents SET body = $2, revision = revision + 1 WHERE id = $1 AND revision = $3', [input.id, input.body, input.revision]);

  return rowCount === 1 ? { kind: 'saved' } : { kind: 'conflict' };
}
