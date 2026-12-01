import { roundCents } from '@acme/pricing/src/internal/round.ts';

export const total = (items: readonly number[]): number => roundCents(items.reduce((sum, item) => sum + item, 0));
