#!/usr/bin/env node
/**
 * Copies the catalog prices to the cache.
 *
 * Run it with `node bin/sync.ts --dry-run`.
 */
import { PRICES } from '../src/price.ts';

console.log(PRICES.length);
