import { Option } from 'effect';

export function findNickname(nickname: Option.Option<string>): string | undefined {
  return Option.getOrUndefined(nickname);
}
