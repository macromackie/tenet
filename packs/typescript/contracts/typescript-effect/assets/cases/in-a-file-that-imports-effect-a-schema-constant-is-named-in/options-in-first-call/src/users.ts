import { Schema } from 'effect';

export const Point = Schema.Struct({ x: Schema.Number, y: Schema.Number });

export const decodePoint = Schema.decodeUnknownSync(Point, { onExcessProperty: 'error' });

export const parse = (input: unknown) => decodePoint(input);
