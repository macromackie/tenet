import { Schema } from 'effect';

export const Order = Schema.Struct({ id: Schema.String, tags: Schema.Array(Schema.String) });
