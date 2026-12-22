import type { Project, View } from "./project-view.ts";
import { Effect, type Scope } from "effect";
import { createGraph, makeParseCache, type ParseCache } from "../../graph/index.ts";
import {
  capture,
  captureGenerated,
  captureSeed,
  type Revision,
  type Snapshot,
  fingerprint,
} from "../../snapshot/index.ts";
import { generatedSource, inspectConfig } from "./tenet-config.ts";
import { source } from "./read-source.ts";
import { indexPolicy } from "./requirements.ts";
import { validateApproval, validateTransition } from "./decision-validation.ts";
import { discover } from "./discover.ts";
import {
  ContractDecisionError,
  contractsError,
  type ContractsError,
  type ReadError,
} from "./errors.ts";
import { previewSeeds } from "./ceiling-adoption.ts";
import type { Contract, Policy, Standard } from "./policy-schema.ts";

function analysisInputs({ head, base, seed }: Project) {
  return {
    head: head.snapshot.id,
    base: base.snapshot.id,
    seed: seed?.snapshot.id ?? null,
    policy: [head.policy.digest, base.policy.digest],
  };
}

const generatedInputs = capture.withGenerated((text) =>
  Effect.map(inspectConfig(text), (inspection) =>
    inspection.kind === "current" ? (inspection.config.roles?.generated ?? []) : [],
  ),
);

const working = Effect.fnUntraced(function* (
  root: string,
  base: string | null,
  missing: "gap" | "error" = "error",
) {
  const revision = yield* capture(root, base, missing);
  const { head } = revision;
  if (!head.file("tenet.toml")) return revision;
  const inspection = yield* inspectConfig(yield* source(head, "tenet.toml"));
  if (inspection.kind !== "current") return revision;
  const paths = inspection.config.roles?.generated?.filter(generatedSource) ?? [];
  return paths.length ? yield* captureGenerated(revision, paths) : revision;
}, generatedInputs);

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
    yield* validateApproval(yield* indexPolicy(base.policy), next);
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

function openViews(cache: ParseCache, standards: readonly Standard[]) {
  const documents = new Map<string, Contract>();
  return Effect.fnUntraced(function* (
    snapshot: Snapshot,
    mode: "preview" | "browse" | "check",
    side?: "base",
  ) {
    const graph = yield* createGraph(snapshot, cache, side);
    const policy = yield* discover({ snapshot, standards, graph, mode, documents });
    if (cache.summaries) {
      const analysis = cache.summaries.bind(["view", snapshot.id, policy.digest]);
      return { snapshot, graph, policy, analysis };
    }
    return { snapshot, graph, policy };
  });
}

function projectError(error: ReadError): ContractsError {
  if (error._tag !== "ContractDecisionError") return contractsError(error);
  // Keep the recovery command visible within the CLI's 500-character error limit.
  return new ContractDecisionError({
    ...error,
    message: error.message.slice(0, 400) + " Run tenet sync --dry-run to review the approval.",
  });
}

export const openProject = Effect.fn("tenet.contracts.openProject")(function* (
  input: {
    root: string;
    base: string | null;
    missingBase?: "gap" | "error";
    fresh?: boolean;
    browse?: boolean;
  },
  standards: readonly Standard[],
): Effect.fn.Return<Project, ReadError, Scope.Scope> {
  const cache = yield* makeParseCache({ fresh: input.fresh ?? false });
  const revision = yield* working(input.root, input.base, input.missingBase);
  const open = openViews(cache, standards);
  const workingView = yield* open(revision.head, input.browse ? "browse" : "check");
  const comparisonGaps: string[] = [];
  if (input.base !== null && !revision.baseSha)
    comparisonGaps.push("Unavailable merge base for " + input.base);
  const base = yield* open(revision.base, "check", "base").pipe(
    Effect.catch((error) => {
      comparisonGaps.push("Unreadable base policy: " + error.message);
      const policy: Policy = {
        contracts: [],
        packs: [],
        config: null,
        topology: null,
        digest: fingerprint(["unavailable/2", revision.base.id]),
      };
      return Effect.map(createGraph(revision.base, cache, "base"), (graph) => ({
        snapshot: revision.base,
        policy,
        graph,
      }));
    }),
  );
  const head = {
    ...workingView,
    revision,
    base: revision.baseSha && !comparisonGaps.length ? base : null,
    comparisonGaps,
  };
  const seed = yield* history(revision, base, head, cache, comparisonGaps);
  const project = { revision, head, base, seed, comparisonGaps };
  if (!cache.summaries || comparisonGaps.length) return project;
  return { ...project, analysis: cache.summaries.bind(analysisInputs(project)) };
}, Effect.mapError(projectError));

export const openPreview = Effect.fn("tenet.contracts.openPreview")(function* (
  root: string,
  standards: readonly Standard[],
) {
  const revision = yield* working(root, null);
  const cache = yield* makeParseCache();
  const open = openViews(cache, standards);
  const head = yield* open(revision.head, "preview");
  const comparisonGaps: string[] = [];
  const base = revision.baseSha
    ? yield* open(revision.base, "preview", "base").pipe(
        Effect.catch((error) => {
          comparisonGaps.push("Unreadable base policy: " + error.message);
          return Effect.succeed(null);
        }),
      )
    : null;
  if (!revision.baseSha) comparisonGaps.push("Missing Git base for scope comparison");
  const view = { ...head, revision, base, comparisonGaps };
  previewSeeds.set(view, revision.headSha);
  return view;
}, Effect.mapError(contractsError));
