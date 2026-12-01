import { Option } from 'effect';

// Option.match and return undefined are avoided here.
const HINT = 'return undefined';

export function label(name: Option.Option<string>): string {
  const first = HINT.match(/return/u);

  return Option.isSome(name) && first !== null ? name.value : Option.getOrElse(name, () => 'none');
}

export function noName(): Option.Option<string> {
  return Option.none();
}
