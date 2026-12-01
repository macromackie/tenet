import { count } from '../shop.ts';
import { ORDERS } from './data/orders.ts';

export const ok = count() > ORDERS.length;
