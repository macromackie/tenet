type Row = { attempt: number; status: string };
type Transaction = {
  execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }>;
  one(sql: string, values: readonly unknown[]): Promise<Row>;
};
type Database = { transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> };

export async function retryJob(database: Database, failedId: string, newId: string): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.execute("INSERT INTO jobs (id, status, attempt, retry_of) VALUES ($1, 'queued', 1, $2)", [newId, failedId]);
  });
}

export async function completeJob(database: Database, jobId: string, attempt: number): Promise<'done' | 'stale'> {
  return database.transaction(async (tx) => {
    const job = await tx.one('SELECT attempt, status FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);

    if (job.attempt !== attempt || job.status !== 'running') {
      return 'stale';
    }

    await tx.execute("UPDATE jobs SET status = 'done' WHERE id = $1", [jobId]);

    return 'done';
  });
}
