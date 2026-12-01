import { Effect } from 'effect';

export const both = (a: () => Promise<number>, b: () => Promise<number>) => Effect.promise(() => Promise.all([a(), b()]));

export const first = (a: () => Promise<number>, b: () => Promise<number>) => Effect.promise(() => Promise.race([a(), b()]));
