import { withTax } from '../src/price.ts';
import { NET_PRICES } from './fixtures/prices.ts';

export const gross = NET_PRICES.map(withTax);
