import { Effect } from 'effect';

export const load = (table: string) => Effect.succeed(table).pipe(Effect.withSpan(`load ${table}`));

export const save = (id: string) => Effect.succeed(id).pipe(Effect.withSpan(''));
