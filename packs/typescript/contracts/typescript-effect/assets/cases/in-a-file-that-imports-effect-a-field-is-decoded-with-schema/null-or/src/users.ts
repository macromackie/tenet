import { Schema } from 'effect';

export const User = Schema.Struct({
  id: Schema.String,
  nickname: Schema.NullOr(Schema.String),
});
