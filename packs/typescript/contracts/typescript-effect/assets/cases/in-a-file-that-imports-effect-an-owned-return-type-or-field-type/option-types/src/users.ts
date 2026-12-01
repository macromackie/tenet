import { Option } from 'effect';

export interface User {
  readonly id: string;
  readonly nickname: Option.Option<string>;
}

export function findNickname(user: User): Option.Option<string> {
  return user.nickname;
}
