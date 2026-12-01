import { Effect, Option } from 'effect';

class Gone extends Error {}

export const strict = (load: Effect.Effect<number, Error>) => load.pipe(Effect.orElseFail(() => new Gone()));

export const fallback = (load: Effect.Effect<number, Error>, other: Effect.Effect<number, Error>) => Effect.orElse(load, () => other);

export const value = (found: Option.Option<number>) => Option.getOrElse(found, () => 0);
