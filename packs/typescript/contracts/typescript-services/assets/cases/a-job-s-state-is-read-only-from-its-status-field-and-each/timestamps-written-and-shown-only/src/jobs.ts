type Status = 'done' | 'queued' | 'running';
type Job = { finishedAt: Date | null; id: string; status: Status };
type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

const NEXT: Record<Status, readonly Status[]> = { done: [], queued: ['running'], running: ['done'] };

export async function finishJob(database: Database, job: Job): Promise<boolean> {
  if (!NEXT[job.status].includes('done')) {
    return false;
  }

  const { rowCount } = await database.execute("UPDATE jobs SET status = 'done', finished_at = now() WHERE id = $1 AND status = $2", [job.id, job.status]);

  return rowCount === 1;
}

export function describeJob(job: Job): string {
  return `${job.id}: ${job.status} ${job.finishedAt?.toISOString() ?? ''}`;
}
