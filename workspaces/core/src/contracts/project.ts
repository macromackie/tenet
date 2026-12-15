import { Effect, Exit, Scope, Schema } from "effect";
import { createGraph } from "../graph/index.ts";
import { createRuntime, type PersistenceAdapter } from "../kernel/index.ts";
import * as S from "../snapshot/index.ts";
import { generatedSource, inspectConfig } from "./config.ts";
import { source } from "./source.ts";
import { indexPolicy } from "./changes.ts";
import { decisionsPath, validateAuthority, validateTransition } from "./decisions.ts";
import { discover } from "./discover.ts";
import { invalid, contractsError, type ContractsError } from "./errors.ts";
import type { MeasurementView, Open, Project, Standard, View } from "./index.ts";

const openView = Effect.fn("tenet.contracts.openView")(function* (
  snapshot: S.Snapshot,
  cache: PersistenceAdapter | null,
  standards: readonly Standard[],
  allowLegacy: boolean,
  previous?: S.Snapshot,
) {
  const runtime = yield* createRuntime(cache, 8);
  const graph = yield* createGraph(snapshot, runtime, previous);
  const policy = yield* discover(snapshot, runtime, standards, graph, allowLegacy);
  return { snapshot, runtime, graph, policy };
}, Effect.mapError(contractsError));

const declarations = Effect.fnUntraced(function* (text: string | null) {
  const inspection = yield* inspectConfig(text);
  if (inspection.kind !== "current") return [];
  return inspection.config.roles?.generated?.filter(generatedSource) ?? [];
});

const diskDeclarations = Effect.fnUntraced(function* (head: S.Snapshot) {
  const runtime = yield* createRuntime(null, 1);
  const path = "tenet.toml";
  if (!(yield* runtime.run(head.exists, path)).value) return [];
  return yield* declarations(yield* source(head, runtime, path));
}, Effect.scoped);

const workingRevision = Effect.fnUntraced(
  function* (captured: S.Revision, edits: S.SnapshotOverlay) {
    const validated = yield* Schema.decodeUnknownEffect(S.SnapshotOverlay)(edits).pipe(
      Effect.mapError((cause) => invalid(cause.message, cause)),
    );
    const policy = validated.find(({ path }) => path === "tenet.toml");
    const host = diskDeclarations(captured.head);
    const paths = yield* policy ? host.pipe(Effect.orElseSucceed(() => [])) : host;
    const disk = paths.length ? yield* S.captureGenerated(captured, paths) : captured;
    if (!validated.length) return disk;
    const active = policy ? yield* declarations(policy.text) : undefined;
    return yield* S.overlay(disk, validated, active);
  },
  Effect.mapError(contractsError),
  Effect.mapError(provenance("head")),
);

export const openProject = Effect.fn("tenet.contracts.openProject")(function* (
  options: Open,
  standards: readonly Standard[],
) {
  if (options.headOnly) {
    if (options.base !== null)
      return yield* invalid("Head-only assessment excludes a comparison base");
    return yield* current(options, standards, options.allowLegacy ?? false);
  }
  const captured = yield* S.capture(options.root, options.base);
  const revision = yield* workingRevision(captured, options.overlay);
  return yield* openViews(options, standards, revision);
}, Effect.mapError(contractsError));

export const openPreview = Effect.fn("tenet.contracts.openPreview")(function* (
  options: Pick<Open, "root" | "overlay">,
  standards: readonly Standard[],
) {
  return yield* current({ ...options, headOnly: true, base: null, cache: null }, standards, true);
}, Effect.mapError(contractsError));

const current = Effect.fnUntraced(function* (
  options: Open,
  standards: readonly Standard[],
  preview: boolean,
) {
  const snapshot = yield* S.captureHead(options.root);
  const captured = { base: snapshot, head: snapshot, changes: [] };
  const { head } = yield* workingRevision(captured, options.overlay);
  return yield* openViews(options, standards, { base: head, head, changes: [] }, preview);
});

function provenance(side: "base" | "head", sha?: string | null) {
  const revision = side === "base" ? (sha ?? "empty tree") : "working tree";
  return (error: ContractsError) => {
    const path = error.path ?? ".contracts";
    return Object.assign(error, {
      side,
      revision,
      path,
      message: side + " (" + revision + ") " + path + ": " + error.message,
    });
  };
}

const seedView = Effect.fn("tenet.contracts.seedView")(function* (
  options: Open,
  base: View,
  head: View,
  sha: string | null,
) {
  const prior = base.policy.ceiling_ratchet;
  const next = head.policy.ceiling_ratchet;
  if (!sha) return null;
  if (next) {
    yield* validateTransition(prior, next);
    yield* validateAuthority(yield* indexPolicy(base.policy), next);
  }
  const seed = next?.seed ?? prior?.seed;
  if (!seed) return null;
  if (seed === sha) return base;
  const snapshot = yield* S.captureSeed(options.root, seed, sha).pipe(
    Effect.mapError((error) => Object.assign(contractsError(error), { path: decisionsPath })),
  );
  if (!snapshot) return null;
  const shared = [base, head].find((view) => S.sameView(snapshot, view.snapshot));
  if (shared) return shared;
  const runtime = yield* createRuntime(options.cache, 8);
  const graph = yield* createGraph(snapshot, runtime, base.snapshot);
  return { snapshot, runtime, graph } satisfies MeasurementView;
}, Effect.mapError(contractsError));

const openViews = Effect.fn("tenet.contracts.openViews")(function* (
  options: Open,
  standards: readonly Standard[],
  revision: S.Revision,
  preview = false,
) {
  const scope = yield* Scope.fork(yield* Effect.scope);
  const close = Effect.fn("tenet.contracts.close")(function* () {
    yield* Scope.close(scope, Exit.void);
  });
  const open = (
    snapshot: S.Snapshot,
    cache: PersistenceAdapter | null,
    side: "base" | "head" = "head",
  ) =>
    Scope.provide(
      openView(snapshot, cache, standards, options.allowLegacy ?? false, revision.base),
      scope,
    ).pipe(
      Effect.map((view) => ({ ...view, root: options.root })),
      Effect.mapError(provenance(side, revision.baseSha)),
    );
  const base = yield* open(revision.base, options.cache, options.headOnly ? "head" : "base").pipe(
    Effect.onError(close),
  );
  let head = base;
  if (!S.sameView(revision.head, revision.base))
    head = yield* open(revision.head, options.cache).pipe(Effect.onError(close));
  else if (revision.head !== revision.base) head = { ...base, snapshot: revision.head };
  const seed = yield* Scope.provide(
    seedView(options, base, head, revision.baseSha ?? null),
    scope,
  ).pipe(Effect.mapError(provenance("head")), Effect.onError(close));
  const project: Project = {
    seed,
    root: options.root,
    base,
    head,
    changes: revision.changes,
    close,
    baseSha: revision.baseSha ?? null,
    comparison: options.headOnly && !preview ? "head-only" : "base",
  };
  owners.set(project, (snapshot) => open(snapshot, null));
  return project;
});

type OpenView = (snapshot: S.Snapshot) => Effect.Effect<View, ContractsError>;
export const owners = new WeakMap<Project, OpenView>();
