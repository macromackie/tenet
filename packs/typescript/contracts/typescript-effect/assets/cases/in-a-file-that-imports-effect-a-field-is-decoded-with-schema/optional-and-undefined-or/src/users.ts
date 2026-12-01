import { Schema } from 'effect';

export const User = Schema.Struct({
  id: Schema.String,
  nickname: Schema.optional(Schema.String),
  email: Schema.UndefinedOr(Schema.String),
});
