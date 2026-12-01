import { readTotal } from './total.ts';

/* @ts-expect-error: a string list is rejected at compile time */
readTotal(['1']);
