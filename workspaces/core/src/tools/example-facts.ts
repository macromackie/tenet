import { Effect, Schema } from "effect";
import type * as C from "../contracts/index.ts";
import * as G from "../graph/index.ts";
import { folderDag } from "./universal/folders.ts";
import { zeroJunk } from "./universal/zero-junk.ts";
import { Inspection } from "./inspection.ts";
import { toolsError, validate } from "./errors.ts";
import type { ProbeReceipt } from "./receipt.ts";
import { checks } from "./catalog.ts";

export function missingEntry(gap: string) {
  return /^No production entry for (.+)\. Declare runtime or external entries\.$/u.exec(gap)?.[1];
}

// Missing roots stop zero-junk before it checks reachability and exports.
// A witness in the resolved subset is also a witness in the full graph.
const resolvedSources = Effect.fnUntraced(function* ({
  check,
  unresolved,
}: {
  check: Inspection;
  unresolved: Set<string>;
}) {
  if (!check.gaps.size) return;
  const { snapshot, graph, policy } = check.ctx;
  const missing = new Set([...check.gaps].map(missingEntry).filter((m) => m !== undefined));
  if (!missing.size && !unresolved.size) return;
  const packages = (yield* graph.packages(".")).value;
  function glob(pattern: string) {
    return snapshot.glob(pattern).filter((path) => {
      if (unresolved.has(path) || /\.(?:go|py|rs)$/u.test(path)) return false;
      return !missing.has(G.packageOwner(packages, path)?.manifest ?? "repository");
    });
  }
  const ctx = { snapshot: { ...snapshot, glob }, graph: { ...graph }, policy };
  const proof = new Inspection(ctx, check.item, check.rule, []);
  yield* zeroJunk(proof);
  return proof;
});

const pair = Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String]));
const folderMembers = Effect.fnUntraced(function* (check: Inspection) {
  const groups = new Map<string, Set<string>>();
  for (const [failure, keys] of check.identities) {
    const folders = new Set<string>();
    for (const key of keys) {
      const [from, to] = yield* validate(pair, key);
      folders.add(from);
      folders.add(to);
    }
    groups.set(failure.anchor, folders);
  }
  return groups;
});

const repository: C.Subject = {
  id: ".",
  role: "repository",
  path: null,
  target: ".",
  symbol: null,
  ratchet: null,
  gap: null,
};

// A base gap can suppress a new failure during regression classification.
function observations(view: C.View) {
  const tasks = new Map<string, Effect.Effect<Inspection>>();
  const proofs = new Map<string, Inspection>();
  const rules = view.policy.packs.flatMap((p) => p.rules);
  const observe = Effect.fnUntraced(function* (clause: string) {
    const builtin = checks.get(clause);
    const rule = rules.find((r) => r.clause === clause);
    if (
      rule?.domain !== "repository" ||
      !builtin ||
      builtin.mode === "authority" ||
      builtin.example === false
    )
      return;
    const cached = tasks.get(clause);
    if (cached) return yield* cached;
    const check = new Inspection(view, repository, rule, []);
    const task = yield* Effect.cached(
      builtin.inspect(check).pipe(
        Effect.catch((e) => Effect.sync(() => check.reject(e.message))),
        Effect.map(() => {
          proofs.set(clause, check);
          return check;
        }),
      ),
    );
    return yield* tasks.getOrInsert(clause, task);
  });
  return { observe, proofs };
}

function origins(issues: readonly G.GraphIssue[]) {
  const unresolved = new Set<string>();
  const attributed = new Map<string, string>();
  for (const issue of issues) {
    if (issue.kind === "ownership" || issue.detail.startsWith("Global script scope")) continue;
    attributed.set(G.diagnostic(issue), issue.path);
    unresolved.add(issue.path);
  }
  return { unresolved, attributed };
}

type GapRequest = {
  view: C.View;
  observe: ReturnType<typeof observations>["observe"];
  attributed: Map<string, string>;
};
const gapOrigins = Effect.fnUntraced(function* ({ view, observe, attributed }: GapRequest) {
  const issues = origins((yield* view.graph.runtimeComponents(".")).issues);
  for (const [gap, path] of issues.attributed) attributed.set(gap, path);
  const hazards = yield* observe("universal@2#hazard-discovery");
  for (const gap of hazards?.gaps ?? []) {
    const file = /^(.+):\d+:\d+ /u.exec(gap)?.[1];
    if (!file || !view.snapshot.file(file)) continue;
    const ops = yield* view.graph.primitiveOperations(file);
    if (ops.gaps.includes(gap) && !ops.issues.some((i) => i.kind === "ownership"))
      attributed.set(gap, file);
  }
  return issues.unresolved;
});

export const exampleFacts = Effect.fnUntraced(function* (view: C.View) {
  const { observe, proofs } = observations(view);
  const folders = new Map<string, Set<string>>();
  const attributed = new Map<string, string>();
  let resolved: Inspection | undefined;
  const originsForGaps = yield* Effect.cached(gapOrigins({ view, observe, attributed }));
  const resolution = yield* Effect.cached(
    Effect.gen(function* () {
      const proof = yield* observe("universal@2#zero-junk");
      if (proof)
        resolved = yield* resolvedSources({ check: proof, unresolved: yield* originsForGaps });
    }),
  );
  const prepareEvidence = Effect.fnUntraced(function* ({ adapter, gaps }: ProbeReceipt) {
    const inspect = checks.get(adapter)?.inspect;
    if (!inspect) return;
    if (gaps.length) yield* originsForGaps;
    else if (inspect !== folderDag) return;
    const proof = yield* observe(adapter);
    if (!proof) return;
    if (inspect === folderDag && !folders.size)
      for (const [anchor, members] of yield* folderMembers(proof)) folders.set(anchor, members);
    if (inspect === zeroJunk) yield* resolution;
  }, Effect.mapError(toolsError));
  const local = new Map<string, Map<string, Inspection>>();
  return {
    attributed,
    local,
    observe,
    proofs,
    folders,
    prepareEvidence,
    resolution: () => resolved,
  };
});
