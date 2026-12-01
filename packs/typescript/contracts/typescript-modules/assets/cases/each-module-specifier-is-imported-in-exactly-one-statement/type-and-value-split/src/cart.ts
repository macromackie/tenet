import type { Price } from './price.ts';
import { readPrice } from './price.ts';

export const LABEL: Price = { cents: readPrice(1).length };
