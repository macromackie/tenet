import { roundCents } from '@acme/pricing';

export const total = (value: number): number => roundCents(value);
