import { Effect } from 'effect';

export const count = (load: Effect.Effect<number, Error>) => Effect.orElseSucceed(load, () => 0);

export const maybe = (load: Effect.Effect<number, Error>) => Effect.option(load);
