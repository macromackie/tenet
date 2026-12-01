import { readPrice } from './price.ts';
import { formatPrice } from './price.ts';

export const LABEL = `${readPrice(1)} ${formatPrice(2)}`;
