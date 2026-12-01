import { Effect, Schedule } from 'effect';

export const load = (fetchOnce: Effect.Effect<string, Error>) => Effect.retry(fetchOnce, Schedule.exponential('100 millis'));
