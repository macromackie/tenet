import { log } from './log.ts';

export function runJob(id: string, work: () => void): void {
  log('job started', { id });
  work();
}
