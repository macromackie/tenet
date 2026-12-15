import { Effect } from "effect";
import { type ReviewError, invalid, reviewError } from "./errors.ts";
import { isDeepStrictEqual } from "node:util";
import type * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import type { Investigation } from "./boundary.ts";
import { resolveChallenge, type Confirmed } from "./challenge.ts";
import type { Clearance } from "./submit.ts";

type Id = C.Obligation["id"];
type Completed = Clearance | Confirmed;
export type ProofContext = {
  investigation: Investigation;
  mechanicalFingerprints: readonly Id[];
  pendingMechanical?: Effect.Effect<readonly Id[], ReviewError>;
  promptDigest: Id;
  verifierConfig: E.SemanticVerifierConfig;
};

function identity(item: C.Obligation, context: ProofContext) {
  const { investigation, mechanicalFingerprints, promptDigest, verifierConfig } = context;

  const { id, cell, subject, target, scope, requirement } = item;
  const policy = cell.startsWith("base/")
    ? investigation.project.base.policy
    : investigation.project.head.policy;
  return {
    obligationId: id,
    cell,
    subject,
    target,
    scope,
    requirement,
    policyDigest: policy.digest,
    mechanicalFingerprints: [...mechanicalFingerprints],
    promptDigest,
    verifierConfig,
  };
}

const checkDecision = Effect.fnUntraced(function* (
  submission: Completed,
  investigation: Investigation,
) {
  const { review, challenge: response } = investigation.assessments();
  const accepted =
    review?.outcome === "proposed" && response ? yield* resolveChallenge(review, response) : review;
  if (!isDeepStrictEqual(accepted, submission))
    return yield* invalid("Decision does not match investigation");
});

const observe = Effect.fnUntraced(function* (submission: Completed, context: ProofContext) {
  const { investigation, promptDigest, verifierConfig } = context;
  const { id, model, summary, citations } = submission;
  if (model !== verifierConfig.model) return yield* invalid("Unexpected reviewer");

  const support: E.SemanticSupport = { citations, model, summary, promptDigest };
  const gaps = new Set(investigation.gaps);
  if (submission.outcome === "holds") {
    if (gaps.size) return yield* invalid("Unresolved evidence gaps");
    return { id, support, failures: [], gap: null };
  }
  const { challenge, failures, gap } = submission;
  if (challenge.challengerModel !== verifierConfig.challengerModel)
    return yield* invalid("Unexpected challenger");

  if (gap) gaps.add(gap);
  return {
    id,
    support: { ...support, challenge },
    failures,
    gap: gaps.size ? [...gaps].join("\n") : null,
  };
});

const run = Effect.fnUntraced(function* (
  item: C.Obligation,
  context: ProofContext,
  observation?: C.Observation,
) {
  const input = identity(item, context);
  const { investigation, promptDigest, verifierConfig } = context;
  if (item !== investigation.item || item.binding.kind !== "semantic")
    return yield* invalid("Wrong investigation");
  const queries = yield* investigation.register();
  const verifier = yield* E.semanticVerifier(promptDigest, verifierConfig);
  const query = {
    name: "review.observation",
    version: 2,
    kind: "derived",
    input: () => Effect.succeed(input),
    output(raw: unknown) {
      if (raw === null) return Effect.succeed(null);
      return E.semanticObservation(raw, item).pipe(Effect.catch(() => Effect.succeed(null)));
    },
    reusable(value: C.Observation | null) {
      return value !== null && value.gap === null;
    },
    evaluate(read: C.Analysis["read"]) {
      if (!observation) return Effect.succeed(null);
      return Effect.as(investigation.replay(read, queries), observation);
    },
  } satisfies Parameters<C.View["runtime"]["run"]>[0];

  const { runtime } = investigation.view;
  const trace = observation
    ? yield* runtime.run(query, input, { fresh: true })
    : yield* runtime.run(query, input);
  if (trace.value === null) return null;
  return { obligation: item, verifier, trace: { ...trace, value: trace.value } };
}, Effect.mapError(reviewError));

export const lookupProof = Effect.fnUntraced(function* (item: C.Obligation, context: ProofContext) {
  if (context.pendingMechanical) return null;
  return yield* run(item, context);
});

export const materializeProof = Effect.fnUntraced(function* (
  item: C.Obligation,
  submission: Completed,
  context: ProofContext,
) {
  yield* checkDecision(submission, context.investigation);
  const observation = yield* observe(structuredClone(submission), context);
  const expected = E.semanticDigest(observation);
  const resolved = { ...context };
  if (context.pendingMechanical) resolved.mechanicalFingerprints = yield* context.pendingMechanical;
  const proof = yield* run(item, resolved, observation);
  if (
    !proof ||
    proof.trace.reused ||
    proof.trace.root.hash !== expected ||
    E.semanticDigest(proof.trace.value) !== expected
  )
    return yield* invalid("Materialized proof does not match the accepted decision");
  return proof;
});
