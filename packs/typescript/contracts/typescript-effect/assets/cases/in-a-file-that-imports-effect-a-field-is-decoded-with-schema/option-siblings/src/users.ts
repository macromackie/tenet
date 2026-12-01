import { Schema as S } from 'effect';

export const User = S.Struct({
  id: S.String,
  nickname: S.optionalWith(S.String, { as: 'Option' }),
  email: S.OptionFromUndefinedOr(S.String),
  phone: S.OptionFromNullOr(S.String),
});
