import { readPrice } from '../billing/index.ts';
import { TAX } from './tax.ts';

export const LABEL = readPrice(TAX);
