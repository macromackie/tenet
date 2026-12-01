type Status = 'done' | 'failed' | 'queued' | 'running';
type Database = { execute(sql: string, values: readonly unknown[]): Promise<{ rowCount: number }> };

const TRANSITIONS: Record<Status, readonly Status[]> = {
  done: [],
  failed: [],
  queued: ['running'],
  running: ['done', 'failed'],
};

export async function moveJob(database: Database, jobId: string, from: Status, to: Status): Promise<void> {
  if (!TRANSITIONS[from].includes(to)) {
    throw new Error(`no edge from ${from} to ${to}`);
  }

  await database.execute('UPDATE jobs SET status = $2 WHERE id = $1', [jobId, to]);
}
