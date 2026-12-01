import { roundCents } from '@acme/pricing';

export const total = (items: readonly number[]): number => roundCents(items.reduce((sum, item) => sum + item, 0));
