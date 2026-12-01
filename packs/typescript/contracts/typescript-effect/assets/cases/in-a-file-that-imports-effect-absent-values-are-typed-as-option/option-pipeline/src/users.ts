import { Option } from 'effect';

const NAMES: Record<string, string> = { a1: 'Ada' };

export function findName(id: string): Option.Option<string> {
  return Option.fromNullable(NAMES[id]);
}

export function greet(id: string): string {
  return findName(id).pipe(
    Option.map((name) => `Hello ${name}`),
    Option.getOrElse(() => 'Hello stranger'),
  );
}
