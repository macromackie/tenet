import { log } from './log.ts';

export function runJob(name: string, work: () => void): void {
  log(`job.${name}.started`, {});
  work();
  log(`job.${name}.finished`, {});
}
