import { type Price, readPrice } from './price.ts';

export const LABEL: Price = { cents: readPrice(1).length };
