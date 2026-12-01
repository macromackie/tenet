import { Option } from 'effect';

export function greet(name: Option.Option<string>): string {
  return Option.match(name, {
    onNone: () => 'Hello stranger',
    onSome: (value) => `Hello ${value}`,
  });
}
