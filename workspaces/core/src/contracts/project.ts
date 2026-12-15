import { Effect, Exit, Scope } from "effect";
import { createGraph } from "../graph/index.ts";
import { createRuntime, type PersistenceAdapter } from "../kernel/index.ts";
import * as S from "../snapshot/index.ts";
import { discover } from "./discover.ts";
import { contractsError, type ContractsError } from "./errors.ts";
import type { Open, Project, Standard, View } from "./index.ts";

const openView = Effect.fn("tenet.contracts.openView")(function* (
  snapshot: S.Snapshot,
  cache: PersistenceAdapter | null,
  standards: readonly Standard[],
  allowLegacy: boolean,
) {
  const runtime = yield* createRuntime(cache, 8);
  const graph = yield* createGraph(snapshot, runtime);
  const policy = yield* discover(snapshot, runtime, standards, graph, allowLegacy);
  return { snapshot, runtime, graph, policy };
}, Effect.mapError(contractsError));

export const openProject = Effect.fn("tenet.contracts.openProject")(function* (
  options: Open,
  standards: readonly Standard[],
) {
  if (options.headOnly) {
    const snapshot = yield* S.captureHead(options.root);
    const current = { base: snapshot, head: snapshot, changes: [] };
    const head = options.overlay.length
      ? (yield* S.overlay(current, options.overlay)).head
      : snapshot;
    return yield* openViews(options, standards, { base: head, head, changes: [] });
  }
  const captured = yield* S.capture(options.root, options.base);
  const revision = options.overlay.length ? yield* S.overlay(captured, options.overlay) : captured;
  return yield* openViews(options, standards, revision);
}, Effect.mapError(contractsError));

export const openPreview = Effect.fn("tenet.contracts.openPreview")(function* (
  options: Pick<Open, "root" | "overlay">,
  standards: readonly Standard[],
) {
  return yield* openProject({ ...options, headOnly: true, base: null, cache: null }, standards);
}, Effect.mapError(contractsError));

const openViews = Effect.fn("tenet.contracts.openViews")(function* (
  options: Open,
  standards: readonly Standard[],
  revision: S.Revision,
) {
  const scope = yield* Scope.fork(yield* Effect.scope);
  const close = Effect.fn("tenet.contracts.close")(function* () {
    yield* Scope.close(scope, Exit.void);
  });
  const open = (snapshot: S.Snapshot, cache: PersistenceAdapter | null) =>
    Scope.provide(openView(snapshot, cache, standards, options.allowLegacy ?? false), scope);
  const base = yield* open(revision.base, options.cache).pipe(Effect.onError(close));
  const head =
    revision.head === revision.base
      ? base
      : yield* open(revision.head, options.cache).pipe(Effect.onError(close));
  const project: Project = { root: options.root, base, head, changes: revision.changes, close };
  owners.set(project, (snapshot) => open(snapshot, null));
  return project;
});

type OpenView = (snapshot: S.Snapshot) => Effect.Effect<View, ContractsError>;
export const owners = new WeakMap<Project, OpenView>();
