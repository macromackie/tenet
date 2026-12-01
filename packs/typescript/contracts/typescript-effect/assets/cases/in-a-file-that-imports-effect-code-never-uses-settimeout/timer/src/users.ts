import { Effect } from 'effect';

export const pause = Effect.async<void>((resume) => {
  setTimeout(() => resume(Effect.void), 2000);
});

export const tick = (run: () => void) => setInterval(run, 1000);
