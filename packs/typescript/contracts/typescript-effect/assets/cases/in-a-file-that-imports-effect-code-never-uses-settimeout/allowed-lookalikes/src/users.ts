import { Effect } from 'effect';

const lanes = { race: (name: string) => name.length };

export const ready = Effect.promise(() => Promise.resolve(lanes.race('a')));

export const later = (scheduler: { setTimeout: (run: () => void) => void }, run: () => void) => scheduler.setTimeout(run);
