const EVENTS = ['job.finished', 'job.started'] as const;

type EventName = (typeof EVENTS)[number];

export function log(event: EventName, fields: Record<string, unknown>): void {
  process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
}
