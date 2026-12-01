import { Effect } from 'effect';
import { decodeBody } from './body.ts';

export const handle = (raw: unknown) => decodeBody(raw).pipe(Effect.map((body) => body.name.toUpperCase()));
