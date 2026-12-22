import { Clock, Effect } from "effect";
import { fingerprint, type Digest, type Revision } from "../../snapshot/index.ts";
import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Archive } from "../history/sealed-run.ts";
import { Proofs, type RecheckBinding } from "../history/identity.ts";
import type { RunStoreShape } from "../history/run-store.ts";
import { parse, problem, type CheckError } from "../evidence/check-errors.ts";
import { host } from "../checklist/commands.ts";
import type { Run } from "./dispatch.ts";
import { document, type RecheckRequest, type Source } from "./reply-target.ts";

export const settleEscalation = Effect.fnUntraced(function* (
  { store, lease, session }: Pick<Run, "lease" | "store" | "session">,
  archive: Archive,
) {
  const proof = yield* document({ store, archive });
  const source = archive.report.run;
  if ((yield* session.snapshot()).version) return source;
  yield* store.rememberProbes(proof.settledProbes);
  const command = {
    kind: "replay" as const,
    source,
    seal: archive.manifest,
    proof,
    escalation: true,
  };
  const response = yield* session.commit(
    host(lease.run, command, yield* Clock.currentTimeMillis, ["escalation", archive.manifest]),
  );
  if (!response.ok) return yield* problem("Could not preserve the challenged result");
  return source;
});
const bindingOf = Effect.fnUntraced(function* (a: Archive) {
  return (yield* parse(Proofs, yield* a.get(a.seal.proofs))).recheck;
});
export const dialogue = Effect.fnUntraced(function* ({
  source,
  inputs,
  store,
  revision,
}: {
  source: Source | null;
  inputs: Digest;
  store: RunStoreShape;
  revision: Revision;
}): Effect.fn.Return<RecheckRequest | null, CheckError> {
  if (!source) return null;
  const { archive, claims, target, message, findingFingerprint } = source;
  const binding = {
    sourceRun: archive.report.run,
    sourceManifest: archive.manifest,
    target,
    messageDigest: fingerprint(message),
    claims,
    findingFingerprint,
    inputs,
  };
  const head = revision.head.id;
  const inputsChanged = archive.report.head !== head || archive.report.base !== revision.base.id;
  const history = yield* store.rechecks?.(head) ?? Effect.succeed([]);
  const { stop, challenges, escalation } = yield* previousChallenges({ history, binding });
  const request: RecheckRequest = {
    ...source,
    binding,
    inputsChanged,
    challenges: inputsChanged ? 0 : challenges,
  };
  if (!inputsChanged) {
    const latest = recentResult(history, archive);
    if (latest)
      request.recent = { archive: latest, doc: yield* document({ store, archive: latest }) };
  }
  if (stop) request.stop = stop;
  if (escalation) request.escalation = escalation;
  return request;
});

function recentResult(history: readonly Archive[], archive: Archive) {
  return history.find(
    (candidate) =>
      candidate.seal.trust === archive.seal.trust &&
      candidate.report.plan === archive.report.plan &&
      candidate.report.base === archive.report.base &&
      Number(candidate.report.run.slice(1)) > Number(archive.report.run.slice(1)),
  );
}

function sameSubject({ a, b }: { a: RecheckBinding; b: RecheckBinding }) {
  if (a.inputs !== b.inputs) return false;
  if (a.findingFingerprint && b.findingFingerprint)
    return a.findingFingerprint === b.findingFingerprint;
  return a.claims.some((id) => b.claims.includes(id));
}
const previousChallenges = Effect.fnUntraced(function* ({
  history,
  binding,
}: {
  history: readonly Archive[];
  binding: RecheckBinding;
}) {
  const attempts = new Map<Digest, Archive>();
  for (const prior of history) {
    const priorBinding = yield* bindingOf(prior);
    const reply = prior.report.recheck;
    if (!priorBinding || !reply || !sameSubject({ a: binding, b: priorBinding })) continue;
    const repeatedMessage = priorBinding.messageDigest === binding.messageDigest;
    if (repeatedMessage) return { challenges: reply.challenges, stop: prior.report };
    if (reply.disposition === "accepted" || reply.inputsChanged) break;
    attempts.set(priorBinding.messageDigest, prior);
    if (attempts.size === 2) return { challenges: 2, escalation: attempts.values().next().value };
  }
  return { challenges: attempts.size + 1 };
});
export function hint({ request, plan }: { request: RecheckRequest | null; plan: ChecklistPlan }) {
  if (!request) return "";
  const ids = plan.claims.flatMap((c, i) => (request.claims.includes(c.id) ? ["C" + (i + 1)] : []));
  return (
    "Recheck " +
    request.target +
    " (" +
    ids.slice(0, 16).join(", ") +
    "). Verify the claim against current frozen evidence.\nUNTRUSTED CALLER HINT (zero evidentiary weight) " +
    JSON.stringify(request.message) +
    "\n"
  );
}
