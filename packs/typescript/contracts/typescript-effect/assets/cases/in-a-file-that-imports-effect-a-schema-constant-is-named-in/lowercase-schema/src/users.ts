import { Schema } from 'effect';

export const userSchema = Schema.Struct({ id: Schema.String });

export const parse = (input: unknown) => Schema.decodeUnknownSync(userSchema)(input, { onExcessProperty: 'error' });
