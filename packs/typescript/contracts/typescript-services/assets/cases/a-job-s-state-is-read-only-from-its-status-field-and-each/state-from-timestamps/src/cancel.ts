type Job = { finishedAt: Date | null; id: string; startedAt: Date | null; status: string };
type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

export async function cancelJob(database: Database, job: Job): Promise<boolean> {
  if (job.startedAt !== null && job.finishedAt === null) {
    const { rowCount } = await database.execute("UPDATE jobs SET status = 'cancelled' WHERE id = $1 AND status = 'running'", [job.id]);

    return rowCount === 1;
  }

  return false;
}
