type Verdict = { attempt: number; jobId: string; result: string };
type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

export async function completeJob(database: Database, verdict: Verdict): Promise<boolean> {
  const { rowCount } = await database.execute(
    "UPDATE jobs SET status = 'done', result = $3 WHERE id = $1 AND attempt = $2 AND status = 'running'",
    [verdict.jobId, verdict.attempt, verdict.result],
  );

  return rowCount === 1;
}
