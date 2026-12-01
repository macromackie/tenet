import { Effect } from 'effect';

const NAMES: Record<string, string> = { a1: 'Ada' };

export function lookup(id: string) {
  if (!(id in NAMES)) {
    return undefined;
  }

  return Effect.succeed(NAMES[id]);
}
