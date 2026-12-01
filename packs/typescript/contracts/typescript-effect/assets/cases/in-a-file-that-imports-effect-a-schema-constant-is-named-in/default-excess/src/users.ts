import { Schema } from 'effect';

export const User = Schema.Struct({ id: Schema.String });

export const parse = (input: unknown) => Schema.decodeUnknownSync(User)(input);

export const lenient = (input: unknown) => Schema.decodeUnknownSync(User, { onExcessProperty: 'ignore' })(input);
