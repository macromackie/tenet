import type { EventName } from './events.ts';

export function emit(name: EventName, fields: Record<string, unknown>): void {
  const line = { at: new Date().toISOString(), event: name, ...fields };

  process.stderr.write(`${JSON.stringify(line)}\n`);
}
