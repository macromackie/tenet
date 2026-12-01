import { Effect, Schedule } from 'effect';

export const load = (fetchOnce: Effect.Effect<string, Error>) => Effect.retry(fetchOnce, Schedule.recurs(3));
