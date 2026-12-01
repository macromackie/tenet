import { Effect, Schedule } from 'effect';

export const watch = (check: Effect.Effect<boolean>) => check.pipe(Effect.repeat(Schedule.spaced('1 second').pipe(Schedule.intersect(Schedule.during('30 seconds')))));

export const load = (fetchOnce: Effect.Effect<string, Error>) => fetchOnce.pipe(Effect.retry({ times: 5 }));
