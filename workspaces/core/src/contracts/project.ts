import { Effect, type Scope } from "effect";
import { createGraph, makeParseCache, type Graph, type ParseCache } from "../graph/index.ts";
import {
  capture,
  captureGenerated,
  captureSeed,
  type Revision,
  type Snapshot,
  fingerprint,
} from "../snapshot/index.ts";
import { generatedSource, inspectConfig } from "./config.ts";
import { source } from "./source.ts";
import { indexPolicy } from "./changes.ts";
import { authorityDigest, staleApproval, validateTransition } from "./decisions.ts";
import { discover, inspectPolicy } from "./discover.ts";
import { contractsError, type ContractsError } from "./errors.ts";
import { previewSeeds } from "./adoption.ts";
import type { Policy, Standard } from "./policy.ts";

export type MeasurementView = { readonly snapshot: Snapshot; readonly graph: Graph };
export type View = MeasurementView & { readonly policy: Policy };
export type Project = {
  readonly revision: Revision;
  readonly base: View;
  readonly head: View;
  readonly seed: MeasurementView | null;
  readonly comparisonGaps: readonly string[];
};

const working = Effect.fnUntraced(function* (root: string, base: string | null) {
  const revision = yield* capture(root, base);
  const { head } = revision;
  if (!head.file("tenet.toml")) return revision;
  const inspection = yield* inspectConfig(yield* source(head, "tenet.toml"));
  if (inspection.kind !== "current") return revision;
  const paths = inspection.config.roles?.generated?.filter(generatedSource) ?? [];
  return paths.length ? yield* captureGenerated(revision, paths) : revision;
});

const history = Effect.fnUntraced(function* (
  revision: Revision,
  base: View,
  head: View,
  cache: ParseCache,
  gaps: string[],
) {
  const prior = base.policy.ceiling_ratchet,
    next = head.policy.ceiling_ratchet;
  if (gaps.length) return null;
  if (next) {
    yield* validateTransition(prior, next);
    const digest = yield* authorityDigest(yield* indexPolicy(base.policy), next);
    if (digest !== next.from) return yield* staleApproval(next);
  }
  const seed = next?.seed ?? prior?.seed;
  if (!seed) return null;
  if (seed === revision.baseSha) return base;
  const snapshot = yield* captureSeed(revision.root, seed, revision.baseSha);
  if (!snapshot) {
    gaps.push("Unavailable ceiling seed " + seed);
    return null;
  }
  return { snapshot, graph: yield* createGraph(snapshot, cache) };
});

const open = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  cache: ParseCache,
  standards: readonly Standard[],
  preview = false,
) {
  const graph = yield* createGraph(snapshot, cache);
  const policy = yield* discover(snapshot, standards, graph, preview);
  return { snapshot, graph, policy };
});

export const inspectProject = Effect.fn("tenet.contracts.inspectProject")(function* (
  input: { root: string; base: string | null },
  standards: readonly Standard[],
) {
  return yield* Effect.gen(function* () {
    const cache = yield* makeParseCache();
    const revision = yield* working(input.root, input.base);
    const graph = yield* createGraph(revision.head, cache);
    const { policy, issue } = yield* inspectPolicy(revision.head, standards, graph);
    const head = { snapshot: revision.head, graph, policy };
    if (issue) return { head, issue };
    const comparisonGaps: string[] = [];
    if (input.base !== null && !revision.baseSha)
      comparisonGaps.push("Unavailable merge base for " + input.base);
    const base = yield* open(revision.base, cache, standards).pipe(
      Effect.catch((error) => {
        comparisonGaps.push("Unreadable base policy: " + error.message);
        const policy: Policy = {
          contracts: [],
          packs: [],
          config: null,
          topology: null,
          digest: fingerprint(["unavailable/2", revision.base.id]),
        };
        return Effect.map(createGraph(revision.base, cache), (graph) => ({
          snapshot: revision.base,
          policy,
          graph,
        }));
      }),
    );
    const seed = yield* history(revision, base, head, cache, comparisonGaps);
    return { revision, head, base, seed, comparisonGaps, issue: null };
  }).pipe(Effect.mapError(contractsError));
});

export const openProject = Effect.fn("tenet.contracts.openProject")(function* (
  input: { root: string; base: string | null },
  standards: readonly Standard[],
): Effect.fn.Return<Project, ContractsError, Scope.Scope> {
  const project = yield* inspectProject(input, standards);
  if (project.issue) return yield* project.issue;
  return project;
});

export const openPreview = Effect.fn("tenet.contracts.openPreview")(function* (
  root: string,
  standards: readonly Standard[],
) {
  const revision = yield* working(root, null);
  const view = yield* open(revision.head, yield* makeParseCache(), standards, true);
  previewSeeds.set(view, revision.headSha);
  return view;
}, Effect.mapError(contractsError));
