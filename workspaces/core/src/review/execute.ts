import { Effect, Schema } from "effect";
import { invalid, reviewError, type ReviewError } from "./errors.ts";
import { ReviewProviderService } from "./provider.ts";
import { Assignments } from "./tracing.ts";
import type * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import type { AdvisoryHint, ReviewJob, ReviewOptions, ReviewResult } from "./index.ts";
import { authorityPrefix, requireBothPolicies, reviewInventory, wordingGaps } from "./authority.ts";
import { Investigation } from "./boundary.ts";
import { Budget } from "./budget.ts";
import { type Config, prepareModels, verifier } from "./models.ts";
import { prefixes } from "./prompt.ts";
import { lookupProof, type ProofContext } from "./proof.ts";
import { session } from "./session.ts";
import { assessed, ReviewState } from "./state.ts";

const missing = "Semantic review requires a configured model provider";

export function selectSemantic(inventory: C.Inventory): readonly C.Obligation[] {
  return inventory.items.filter((item) => item.binding.kind === "semantic");
}

function within(path: string, root: string) {
  return root === "." || path === root || path.startsWith(root + "/");
}

const relevant = Effect.fnUntraced(function* (check: C.Obligation, item: C.Obligation) {
  if (check.binding.kind === "semantic") return false;
  if (check.cell.endsWith("/base") !== item.cell.endsWith("/base")) return false;
  if (within(item.target, check.target) || within(check.target, item.target)) return true;
  if (check.scope !== "component") return false;
  const members = yield* Schema.decodeUnknownEffect(
    Schema.fromJsonString(Schema.Array(Schema.String)),
  )(check.subject);
  return members.some((path) => within(path, item.target));
}, Effect.mapError(reviewError));

function mechanicalDigest(id: C.Obligation["id"], result?: E.ObligationAssessment) {
  if (!result) return E.semanticDigest([id, "missing"]);
  if (!("proof" in result)) return E.semanticDigest([id, result.outcome, [], result.reason]);
  const { obligation, trace } = result.proof;
  const findings = trace.value.failures.map((d) => E.findingFingerprint(obligation, d));
  return E.semanticDigest([id, result.outcome, findings.sort(), trace.value.gap, trace.root]);
}

type Id = C.Obligation["id"];

const mechanical = Effect.fnUntraced(function* (job: ReviewJob, ids: readonly Id[]) {
  if (!job.mechanical) return ids.map((id) => mechanicalDigest(id));
  const results = yield* job.mechanical(ids);
  const byId = new Map(results.map((result) => [result.id, result]));
  return ids.map((id) => mechanicalDigest(id, byId.get(id)));
});

// A cold review can investigate while native checks run. This hint only decides
// when to wait for results. Every proof still needs the actual fingerprints.
const mechanicalContext = Effect.fnUntraced(function* (
  job: ReviewJob,
  investigation: Investigation,
) {
  const { item, view } = investigation;
  const checks = yield* Effect.filter(job.inventory.items, (check) => relevant(check, item));
  const ids = checks.map((check) => check.id);
  if (!ids.length) return { mechanicalFingerprints: [] };
  ids.sort();
  if (!job.mechanical || !job.options)
    return { mechanicalFingerprints: yield* mechanical(job, ids) };
  const key = E.semanticDigest([item.id, ids]);
  const hint = yield* view.runtime.run(
    {
      name: "review.mechanicalScope",
      version: 1,
      kind: "derived",
      input: () => Effect.succeed(key),
      output: (raw) => Effect.succeed(raw === true),
      evaluate: () => Effect.succeed(true),
    },
    key,
  );
  if (hint.reused) return { mechanicalFingerprints: yield* mechanical(job, ids) };
  return { mechanicalFingerprints: ids, pendingMechanical: mechanical(job, ids) };
}, Effect.mapError(reviewError));

const configure = Effect.fnUntraced(function* (input: ReviewOptions) {
  const provider = yield* ReviewProviderService;
  const { coordinator, tiers, limits, classify } = input;
  const options = { ...structuredClone({ coordinator, tiers, limits, classify }), provider };
  const budget = yield* Budget.make(options.limits);
  return { options, budget };
});

function configurations(options?: Config) {
  if (!options)
    return [{ model: "unconfigured", effort: "off", settingsDigest: E.semanticDigest(null) }];
  const unique = new Map<Id, E.SemanticVerifierConfig>();
  for (const choice of Object.values(options.tiers)) {
    const config = verifier(options, choice, options.tiers.deep);
    unique.set(E.semanticDigest(config), config);
  }
  return Array.from(unique.values());
}

type Publish = (result: E.ObligationAssessment) => Effect.Effect<void, ReviewError>;

const lookup = Effect.fnUntraced(function* (
  job: ReviewJob,
  items: readonly C.Obligation[],
  comparisons: Effect.Success<ReturnType<typeof wordingGaps>>,
  promptDigest: C.Obligation["id"],
  accept: (proof: E.Proof) => Effect.Effect<boolean, ReviewError>,
  options?: Config,
) {
  const work = new Map<string, ProofContext>();
  const candidates = configurations(options);
  for (const item of items) {
    const investigation = comparisons.get(item.id) ?? new Investigation(job.project, item);
    const checks = yield* mechanicalContext(job, investigation);
    for (const verifierConfig of candidates) {
      const context = { investigation, ...checks, promptDigest, verifierConfig };
      work.set(item.id, context);
      const proof = yield* lookupProof(item, context);
      if (proof && (yield* accept(proof))) break;
    }
  }
  return work;
});

type Hint = AdvisoryHint &
  Partial<Pick<C.Inventory, "snapshot" | "baseSnapshot" | "policy">> & {
    requirement?: C.Obligation["requirement"] | null;
  };

function matches(hint: Hint, inventory: C.Inventory, item: C.Obligation) {
  if (item.clause !== hint.clause) return false;
  if (hint.requirement === undefined) return true;
  return (
    item.cell === "head/head" &&
    item.requirement === hint.requirement &&
    inventory.snapshot === hint.snapshot &&
    inventory.baseSnapshot === hint.baseSnapshot &&
    inventory.policy === hint.policy
  );
}

function schedulingHints(job: ReviewJob, state: ReviewState) {
  const items = Array.from(state.work.values(), (work) => work.investigation.item);
  const pending = items.filter((item) => !state.results.has(item.id));
  const hints: AdvisoryHint[] = [];
  // Reserve room for the schedulingOnly key, instruction and JSON wrapper in session().
  const budget = 2_000 - 200;
  const playbook = job.playbook ?? [];
  const ranked = playbook.toSorted((a, b) => b.occurrences - a.occurrences);
  for (const hint of ranked) {
    const { kind, clause, occurrences, paths, note } = hint;
    const relevant = pending.filter((item) => matches(hint, job.inventory, item));
    if (kind !== "timing" && !relevant.length) continue;
    const selected = paths.filter((path) =>
      relevant.some((item) => within(path, item.target) || within(item.target, path)),
    );
    if (paths.length && !selected.length) continue;
    const candidate = { kind, clause, occurrences, paths: selected, note };
    if (Buffer.byteLength(JSON.stringify([...hints, candidate]), "utf8") <= budget)
      hints.push(candidate);
  }
  return hints;
}

const review = Effect.fnUntraced(function* (
  job: ReviewJob,
  items: readonly C.Obligation[],
  results: Map<string, E.ObligationAssessment>,
  publish: Publish,
  runtime: Effect.Success<ReturnType<typeof configure>> | undefined,
  comparisons: Effect.Success<ReturnType<typeof wordingGaps>>,
) {
  const prefix = authorityPrefix(prefixes(job.project), comparisons);
  const accept = Effect.fnUntraced(function* (proof: E.Proof) {
    const result = requireBothPolicies(comparisons, assessed(proof));
    if (result.outcome === "unverified") return false;
    yield* publish(result);
    return true;
  });
  const work = yield* lookup(job, items, comparisons, prefix.digest, accept, runtime?.options);

  let reason = missing;
  if (results.size < items.length && runtime) {
    const { budget, options } = runtime;
    const assignments = new Assignments({
      role: "coordinator",
      id: items.map((o) => o.id).join(","),
    });
    const models = yield* prepareModels(options, budget, assignments);
    if (models) {
      const submit: Publish = (result) => publish(requireBothPolicies(comparisons, result));
      const state = new ReviewState(options, assignments, budget, work, results, submit);
      yield* session(job, state, prefix, models, schedulingHints(job, state));
      reason = budget.reason || "Semantic review ended without a supported decision";
    }
  }
  for (const { id } of items) {
    if (!results.has(id)) yield* publish({ id, outcome: "unverified", reason });
  }
});

function publisher(job: ReviewJob, results: Map<string, E.ObligationAssessment>): Publish {
  const historical = new Set(
    job.inventory.items.filter((item) => item.cell.endsWith("/base")).map((item) => item.id),
  );
  return Effect.fnUntraced(function* (result: E.ObligationAssessment) {
    if (results.has(result.id)) return yield* invalid("Duplicate assessment");
    results.set(result.id, result);
    if (historical.has(result.id)) return;
    yield* job.emit(E.assessmentProgress(result));
  });
}

export function execute(
  job: ReviewJob,
): Effect.Effect<ReviewResult, ReviewError, ReviewProviderService> {
  return run(job);
}

const run = Effect.fn("tenet.review.execute")(function* (job: ReviewJob) {
  const results = new Map<string, E.ObligationAssessment>();
  const publish = publisher(job, results);
  const comparisons = yield* wordingGaps(job);
  const inventory = reviewInventory(job.inventory, comparisons);
  const items = selectSemantic(inventory);
  let costUsd = 0;
  if (inventory.mode === "mechanical") {
    for (const { id } of items) {
      yield* publish({
        id,
        outcome: "excluded",
        reason: "Semantic obligation excluded in mechanical mode",
      });
    }
  } else if (items.length) {
    const runtime = job.options ? yield* configure(job.options) : undefined;
    yield* review(job, items, results, publish, runtime, comparisons);
    costUsd = runtime?.budget.costUsd ?? 0;
  }
  const result: ReviewResult = {
    results: [...results.values()],
    end: "finished",
    error: null,
    costUsd,
  };
  if (inventory !== job.inventory) result.inventory = inventory;
  yield* Effect.annotateCurrentSpan("cost_usd", costUsd);
  return result;
});
