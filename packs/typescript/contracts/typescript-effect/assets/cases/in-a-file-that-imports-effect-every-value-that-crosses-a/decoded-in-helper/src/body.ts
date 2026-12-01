import { Schema } from 'effect';

const Body = Schema.Struct({ name: Schema.String });

export const decodeBody = Schema.decodeUnknown(Body);
