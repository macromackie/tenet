import { EVENT } from './events.ts';
import { emit } from './log.ts';

export function runJob(id: string, work: () => void): void {
  emit(EVENT.started, { id });
  work();
  emit(EVENT.finished, { id });
}
