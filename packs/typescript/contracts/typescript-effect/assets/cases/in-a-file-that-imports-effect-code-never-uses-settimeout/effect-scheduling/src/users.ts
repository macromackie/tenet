import { Effect, Schedule } from 'effect';

export const poll = (check: Effect.Effect<boolean>) => check.pipe(Effect.repeat(Schedule.spaced('1 second').pipe(Schedule.compose(Schedule.recurs(5)))));

export const pause = Effect.sleep('2 seconds');

export const both = (a: Effect.Effect<number>, b: Effect.Effect<number>) => Effect.all([a, b], { concurrency: 2 });
