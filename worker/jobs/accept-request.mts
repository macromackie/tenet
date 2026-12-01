/** Turning the request line into a decoded request, or the error the job ends with. */
import { Option, Result } from 'effect';
import { decodeRequest, type JobError, type Request } from '../protocol/index.mts';
import { stripControl } from './strip-control.mts';

/** The only protocol version this worker speaks. */
const PROTOCOL = 1;

/** The longest message kept in a `bad_request` error. */
const MAX_DETAIL_CHARS = 400;

const NOT_JSON = { code: 'bad_request', message: 'the request line is not JSON' } as const satisfies JobError;
const NO_LINE = { code: 'bad_request', message: 'standard input closed before a request line' } as const satisfies JobError;
const WRONG_PROTOCOL = { code: 'protocol', message: 'the worker speaks protocol 1 only' } as const satisfies JobError;

/** Input of `acceptRequest`. */
type AcceptRequestInput = { readonly line: Option.Option<string> };

/** A parsed JSON value, not yet trusted. */
type Parsed = { readonly value: unknown };

/** Input of `parseJson`. */
type ParseJsonInput = { readonly text: string };

/** The error of a line that is not JSON. */
function refuseJson(): JobError {
  return NOT_JSON;
}

/** Parses JSON text, or fails with `bad_request`. */
function parseJson({ text }: ParseJsonInput): Result.Result<Parsed, JobError> {
  function readJson(): Parsed {
    const value: unknown = JSON.parse(text);

    return { value };
  }

  return Result.try({ catch: refuseJson, try: readJson });
}

/** Input of `hasProtocol`. */
type HasProtocolInput = Parsed;

/** Input of `decodeParsed`. */
type DecodeParsedInput = Parsed;

/** Tells whether a parsed request names protocol version 1, before anything else of it is trusted. */
function hasProtocol({ value }: HasProtocolInput): boolean {
  const isObject = typeof value === 'object' && value !== null;

  return isObject && 'protocol' in value && value.protocol === PROTOCOL;
}

/** Decodes a parsed request whose protocol version is right. */
function decodeParsed({ value }: DecodeParsedInput): Result.Result<Request, JobError> {
  if (!hasProtocol({ value })) {
    return Result.fail(WRONG_PROTOCOL);
  }

  const decoded = decodeRequest(value);

  return Result.mapError(decoded, (error): JobError => {
    const text = `the request does not match the protocol: ${error.message}`;
    const message = stripControl({ text }).slice(0, MAX_DETAIL_CHARS);

    return { code: 'bad_request', message };
  });
}

/**
 * Accepts the request line. A version other than 1 is a `protocol` error, checked first because nothing else of
 * such a request can be read. A missing line, a line that is not JSON and an invalid request are `bad_request`.
 */
export function acceptRequest({ line }: AcceptRequestInput): Result.Result<Request, JobError> {
  if (Option.isNone(line)) {
    return Result.fail(NO_LINE);
  }

  const parsed = parseJson({ text: line.value });

  return Result.flatMap(parsed, (value) => decodeParsed(value));
}
