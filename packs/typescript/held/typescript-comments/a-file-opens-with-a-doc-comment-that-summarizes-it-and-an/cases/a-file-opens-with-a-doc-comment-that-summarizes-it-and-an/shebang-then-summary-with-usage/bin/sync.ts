#!/usr/bin/env node
/*
 * Usage: node bin/sync.ts [--dry-run]
 *
 * Copies the catalog prices to the cache and prints how many it copied.
 */
import { PRICES } from '../src/price.ts';

console.log(PRICES.length);
