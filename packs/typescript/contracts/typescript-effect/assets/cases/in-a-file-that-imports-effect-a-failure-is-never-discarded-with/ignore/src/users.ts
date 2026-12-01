import { Effect } from 'effect';

export const notify = (send: Effect.Effect<void, Error>) => send.pipe(Effect.ignore);
