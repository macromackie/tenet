import { Option } from 'effect';

export interface User {
  readonly id: string;
  readonly nickname: Option.Option<string>;
}

export function makeUser(id: string, raw: string | null): User {
  return { id, nickname: Option.fromNullable(raw) };
}
