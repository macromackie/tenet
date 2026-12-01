import { Effect, Schedule } from 'effect';

export const watch = (check: Effect.Effect<boolean>) => check.pipe(Effect.repeat(Schedule.spaced('1 second')));
