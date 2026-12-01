import { Effect } from 'effect';

export const load = (id: string) => (id === '' ? Effect.fail(new Error('empty id')) : Effect.succeed(id));
