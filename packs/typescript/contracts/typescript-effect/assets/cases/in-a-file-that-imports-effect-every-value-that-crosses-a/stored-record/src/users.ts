import { Effect } from 'effect';

export const readCount = (stored: string) => Effect.sync(() => (JSON.parse(stored) as { count: number }).count + 1);
