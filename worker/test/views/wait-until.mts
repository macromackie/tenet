import { Effect, Schedule } from 'effect';

const POLL = Schedule.spaced('100 millis');
const WAIT_MS = 30_000;

function isTrue(isMet: boolean): boolean {
  return isMet;
}

/** Wait until `check` holds, polling it, for at most 30 seconds. */
export async function waitUntil(check: () => Promise<boolean>): Promise<void> {
  const probe = Effect.promise(check);
  const repeated = Effect.repeat(probe, { schedule: POLL, until: isTrue });
  const bounded = Effect.timeout(repeated, WAIT_MS);

  await Effect.runPromise(bounded);
}
