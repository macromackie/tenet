import type { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { Context, Effect, Exit, Layer, Metric, Scope } from "effect";
import type * as K from "../kernel/index.ts";
import type { GraduationProposal, Playbook, Sealed } from "../evidence/index.ts";
import type { StorageError } from "./errors.ts";
import { graduations } from "./graduation.ts";
import { read, recent } from "./history.ts";
import { readPlaybook, regenerate } from "./playbook.ts";
import { cache } from "./queries.ts";
import { collect, DEFAULT_RETENTION, type Budget } from "./retention.ts";
import { createRunSpanSink, publish, type RunSpanSink } from "./runs.ts";
import {
  copySession,
  sessionDirectory,
  sessionPath,
  sessionWriter,
  type SessionCopy,
} from "./sessions.ts";
import { latestSummary, publishSummary, type Latest } from "./summary.ts";
import { writer } from "./sqlite.ts";

export {
  type StorageError,
  StorageIoError,
  StorageSqliteError,
  StorageCorruptError,
  StorageNotFoundError,
  StorageInvalidError,
} from "./errors.ts";
export type { RunSpanSink };

export interface History {
  latestSummary(): Effect.Effect<Latest | null>;
  latestOverlaySummary(): Effect.Effect<Latest | null>;
  readPlaybook(): Effect.Effect<Playbook, StorageError>;
  readGraduations(): Effect.Effect<readonly GraduationProposal[], StorageError>;
  copySession(run: string): Effect.Effect<SessionCopy | null, StorageError, Scope.Scope>;
  read(run: string | null): Effect.Effect<Sealed | null, StorageError>;
  sessionPath(run: string): Effect.Effect<string | null, StorageError>;
}

export interface Store extends History {
  readonly cache: K.PersistenceAdapter;
  sessionDirectory(run: string): Effect.Effect<string, StorageError>;
  createRunSpanSink(run: string): Effect.Effect<RunSpanSink, StorageError, Scope.Scope>;
  publish(run: Sealed, repository?: K.Json): Effect.Effect<void, StorageError>;
  gc(keep: Budget): Effect.Effect<void, StorageError>;
}

export class StorageService extends Context.Service<StorageService, Store>()(
  "tenet/storage/Storage",
) {}

function history(db: Database | null, base: string): History {
  return {
    latestSummary: () => latestSummary(base),
    latestOverlaySummary: () => latestSummary(base, true),
    read: (run) => read(db, base, run),
    readPlaybook: () => readPlaybook(db, base),
    readGraduations: () => Effect.flatMap(recent(db, base), ({ runs }) => graduations(runs)),
    copySession: (run) => copySession(base, run),
    sessionPath: (run) => sessionPath(db, base, run),
  };
}

export const openHistory = Effect.fn("tenet.storage.openHistory")(function* (root: string) {
  return yield* Effect.sync(() => history(null, resolve(root, ".tenet")));
});

const publishedRuns = Metric.counter("tenet.storage.runs.published");

function maintenance(effect: Effect.Effect<void, StorageError>) {
  return Effect.catch(effect, (error) => Effect.logDebug("Deferred storage maintenance", error));
}

export const openStore = Effect.fn("tenet.storage.openStore")(function* (
  root: string,
  retention: Budget = DEFAULT_RETENTION,
): Effect.fn.Return<Store, StorageError, Scope.Scope> {
  const base = resolve(root, ".tenet");
  const scope = yield* Scope.fork(yield* Effect.scope);
  const sessions = yield* writer(base).pipe(
    Effect.flatMap((db) => sessionWriter(db, base)),
    Scope.provide(scope),
    Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
  );
  const { db } = sessions;
  return {
    ...history(db, base),
    cache: cache(db),
    sessionDirectory: (run) => sessionDirectory(sessions, run),
    createRunSpanSink: (run) => createRunSpanSink(sessions, run),
    publish: Effect.fn("tenet.storage.publishRun")(function* (run: Sealed, repository?: K.Json) {
      const verified = yield* publish(sessions, run);
      yield* maintenance(publishSummary(db, base, verified.sealed, repository));
      yield* Metric.update(publishedRuns, 1);
      yield* maintenance(collect(db, base, retention, verified.files));
      yield* maintenance(regenerate(db, base, verified));
    }),
    gc: Effect.fn("tenet.storage.gc")(function* (keep: Budget) {
      yield* collect(db, base, keep);
      yield* regenerate(db, base);
    }),
  };
});

export function storageLayer(root: string) {
  return Layer.effect(StorageService, openStore(root));
}
