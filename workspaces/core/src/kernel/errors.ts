import { Data } from "effect";

type Failure = { readonly message: string; readonly cause?: unknown };

export class QueryCycleError extends Data.TaggedError("QueryCycleError")<Failure> {}
export class QueryClosedError extends Data.TaggedError("QueryClosedError")<Failure> {}
export class QueryInvalidError extends Data.TaggedError("QueryInvalidError")<Failure> {}
export class QueryExpiredError extends Data.TaggedError("QueryExpiredError")<Failure> {}
export class QueryPersistenceError extends Data.TaggedError("QueryPersistenceError")<Failure> {}
export class QueryConcurrencyError extends Data.TaggedError("QueryConcurrencyError")<Failure> {}

export type KernelError =
  | QueryCycleError
  | QueryClosedError
  | QueryInvalidError
  | QueryExpiredError
  | QueryPersistenceError
  | QueryConcurrencyError;
