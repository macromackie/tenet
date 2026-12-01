import { Effect, Schema } from 'effect';

export const User = Schema.Struct({ id: Schema.String });

export const parse = (input: unknown) => Schema.decodeUnknown(User)(input, { onExcessProperty: 'error' });

export const run = Effect.fn('parse')(parse);
