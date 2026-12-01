type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

const TERMINAL = ['done', 'failed'] as const;

export async function retryJob(database: Database, jobId: string): Promise<boolean> {
  const { rowCount } = await database.execute("UPDATE jobs SET status = 'queued', attempt = attempt + 1 WHERE id = $1 AND status = ANY($2)", [jobId, TERMINAL]);

  return rowCount === 1;
}
