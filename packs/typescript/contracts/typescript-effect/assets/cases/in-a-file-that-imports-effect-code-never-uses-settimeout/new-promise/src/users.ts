import { Effect } from 'effect';

export const pause = Effect.promise(() => new Promise<void>((resolve) => queueMicrotask(resolve)));
