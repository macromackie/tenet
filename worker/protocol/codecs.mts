/** Decoders and encoders of the job protocol. Each one refuses an unknown field. */
import { Schema } from 'effect';
import { Event } from './event/index.mts';
import { AnyRequest } from './request/index.mts';

/** Decodes a parsed request line into a `Result` of the request or a schema error. */
export const decodeRequest = Schema.decodeUnknownResult(AnyRequest, { onExcessProperty: 'error' });

/** Decodes a parsed event line into a `Result` of the event or a schema error. */
export const decodeEvent = Schema.decodeUnknownResult(Event, { onExcessProperty: 'error' });

/** Validates an event and returns a `Result` of its JSON value or a schema error. */
export const encodeEvent = Schema.encodeUnknownResult(Event, { onExcessProperty: 'error' });
