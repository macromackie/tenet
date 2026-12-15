import type { Selection } from "./batch.ts";
import type { Effect } from "effect";
import type { KernelError } from "./errors.ts";
import type { Digest, Json } from "./fingerprint.ts";
import type { Dependency, Key, Memo } from "./validate.ts";

export { Digest, Json, fingerprint, hashBytes, isDigest, queryId } from "./fingerprint.ts";
export { Dependency, Key, Memo, decodeSchema } from "./validate.ts";
export {
  type KernelError,
  QueryClosedError,
  QueryConcurrencyError,
  QueryCycleError,
  QueryExpiredError,
  QueryInvalidError,
  QueryPersistenceError,
} from "./errors.ts";
export { createRuntime } from "./runtime.ts";
export {
  SpanRecord,
  encodeSpanLine,
  makeJsonlTracerLayer,
  makeObservabilityLayer,
  queriesReusedTotal,
} from "./observability.ts";

export interface Chunks {
  read(key: Digest): Effect.Effect<string | null>;
  write(key: Digest, text: string): Effect.Effect<void>;
}

export interface PersistenceAdapter {
  readonly chunks?: Chunks;
  load(id: Digest, requested?: Key): Effect.Effect<unknown, KernelError>;
  replace(id: Digest, memo: Memo): Effect.Effect<void, KernelError>;
  dependents(id: Digest): Effect.Effect<readonly Digest[], KernelError>;
}

export interface Reader {
  get<I extends Json, O extends Json, E = never, R = never>(
    q: Query<I, O, E, R>,
    input: I,
  ): Effect.Effect<O, E | KernelError, R>;
}

export interface Query<I extends Json, O extends Json, E = never, R = never> {
  name: string;
  version: number;
  kind: "input" | "derived";
  input(raw: unknown): Effect.Effect<I, KernelError>;
  output(raw: unknown): Effect.Effect<O, KernelError>;
  evaluate(read: Reader, input: I): Effect.Effect<O, E, R>;
  reusable?(value: O): boolean;
  /** Only queries whose reader edges cover every variable input can cross snapshots. */
  incremental?: boolean;
}

export type Trace<O> = {
  value: O;
  root: Dependency;
  deps: readonly Dependency[];
  reused: boolean;
};

export interface QueryRuntime {
  beginBatch(key: Digest, previous: Digest, select: Selection): Effect.Effect<void>;
  saveBatch(): Effect.Effect<void>;
  register<I extends Json, O extends Json, E = never, R = never>(
    q: Query<I, O, E, R>,
  ): Effect.Effect<void, KernelError, R>;
  run<I extends Json, O extends Json, E = never, R = never>(
    q: Query<I, O, E, R>,
    input: I,
    options?: { fresh?: boolean },
  ): Effect.Effect<Trace<O>, E | KernelError, R>;
  close(): Effect.Effect<void>;
}
export { dependency, dependencyId, direct, expand as expandDependencies } from "./dependencies.ts";
