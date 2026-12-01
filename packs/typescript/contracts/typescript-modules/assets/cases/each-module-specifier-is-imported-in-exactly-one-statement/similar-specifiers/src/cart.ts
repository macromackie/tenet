import { readPrice } from './price.ts';
import { PRICES } from './prices.ts';

export const LABEL = `${readPrice(1)} ${PRICES.length}`;
