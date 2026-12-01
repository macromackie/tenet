import { Effect } from 'effect';

export interface User {
  readonly id: string;
  readonly nickname: string | null;
}

export const load = (id: string): Effect.Effect<User> => Effect.succeed({ id, nickname: null });
