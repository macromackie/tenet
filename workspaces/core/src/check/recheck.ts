import { Clock, Effect } from "effect";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import type { ChecklistPlan } from "../contracts/index.ts";
import type { Archive } from "./history.ts";
import { Proofs, type RecheckBinding, type Request } from "./identity.ts";
import { Coordinator, RunStore, type RunStoreShape } from "./ports.ts";
import { parse, problem } from "./errors.ts";
import { ChecklistDoc, type CheckReport } from "./types.ts";
import { host } from "./commands.ts";
import type { Run } from "./dispatch.ts";
import { outcome } from "./rollup.ts";

const document = Effect.fnUntraced(function* ({
  store,
  archive,
}: {
  store: RunStoreShape;
  archive: Archive;
}) {
  return (
    store.verifiedProof?.(archive)?.doc ??
    (yield* parse(ChecklistDoc, yield* archive.get(archive.seal.document)))
  );
});
export const settleEscalation = Effect.fnUntraced(function* ({
  r,
  archive,
}: {
  r: Run;
  archive: Archive;
}) {
  const proof = yield* document({ store: r.store, archive });
  const source = archive.report.run;
  if ((yield* r.session.snapshot()).version) return source;
  for (const { target, object } of proof.settledProbes)
    yield* r.store.rememberProbe(target, object);
  const command = {
    kind: "replay" as const,
    source,
    seal: archive.manifest,
    proof,
    escalation: true,
  };
  const response = yield* r.session.commit(
    host(r.lease.run, command, yield* Clock.currentTimeMillis, ["escalation", archive.manifest]),
  );
  if (!response.ok) return yield* problem("Could not preserve the challenged result");
  return source;
});
function select({ doc, handle }: { doc: ChecklistDoc; handle: string }) {
  const finding = doc.findings.find((f) => f.id === handle);
  const claim = handle.startsWith("C") ? doc.claims[Number(handle.slice(1)) - 1] : undefined;
  return {
    claims: finding?.claims ?? (claim ? [claim.id] : []),
    findingFingerprint: finding?.fingerprint ?? null,
  };
}
function hintText({ coordinator, raw }: { coordinator: typeof Coordinator.Service; raw: string }) {
  return (coordinator.sanitize?.(raw) ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .trim()
    .slice(0, 512);
}
export const resolveReply = Effect.fnUntraced(function* (request: Request) {
  const reply = request.reply;
  if (!reply) return { req: request, source: null };
  const [run = "", handle = ""] = reply.target.split("/");
  const store = yield* RunStore;
  const coordinator = yield* Coordinator;
  const archive = yield* store
    .read(run)
    .pipe(Effect.mapError(() => problem("Cannot verify sealed run " + run + ".")));
  if (archive.seal.trust !== coordinator.verifier.trust || archive.missing.length)
    return yield* problem("Unavailable or untrusted run " + run);
  const doc = yield* document({ store, archive });
  const { claims, findingFingerprint } = select({ doc, handle });
  if (!claims.length) return yield* problem("Unknown recheck target " + reply.target);
  const message = hintText({ coordinator, raw: reply.message });
  const { comparison } = doc.activity;
  const base = comparison === "HEAD" ? null : comparison;
  const req = { ...request, scope: archive.report.scope, base };
  const required = doc.claims.filter((c) => claims.includes(c.id)).flatMap((c) => c.required);
  const triggers = doc.findings
    .filter((f) => f.claims.some((id) => claims.includes(id)))
    .map(({ claims, location }) => ({ claims, location }));
  const source = {
    previousState: outcome(doc.claims.filter((c) => claims.includes(c.id))),
    triggers,
    required,
    archive,
    doc,
    claims,
    message,
    target: reply.target,
    findingFingerprint,
  };
  return { req, source };
});
type Source = NonNullable<Effect.Success<ReturnType<typeof resolveReply>>["source"]>;
export type RecheckRequest = Source & {
  binding: RecheckBinding;
  inputsChanged: boolean;
  challenges: number;
  stop?: CheckReport;
  escalation?: Archive;
  recent?: Pick<Source, "doc" | "archive">;
};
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
  revision: import("../snapshot/index.ts").Revision;
}): Effect.fn.Return<RecheckRequest | null, import("./errors.ts").CheckError> {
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
  const latest = history.find(
    (a) =>
      a.seal.trust === archive.seal.trust &&
      a.report.plan === archive.report.plan &&
      a.report.base === archive.report.base &&
      Number(a.report.run.slice(1)) > Number(archive.report.run.slice(1)),
  );
  return {
    ...source,
    ...(latest && !inputsChanged
      ? { recent: { archive: latest, doc: yield* document({ store, archive: latest }) } }
      : {}),
    binding,
    inputsChanged,
    challenges: inputsChanged ? 0 : challenges,
    ...(stop ? { stop } : {}),
    ...(escalation ? { escalation } : {}),
  };
});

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
    const b = yield* bindingOf(prior);
    const reply = prior.report.recheck;
    if (!b || !reply || !sameSubject({ a: binding, b })) continue;
    if (b.messageDigest === binding.messageDigest)
      return { challenges: reply.challenges, stop: prior.report };
    if (reply.disposition === "accepted" || reply.inputsChanged) break;
    attempts.set(b.messageDigest, prior);
    if (attempts.size === 2) return { challenges: 2, escalation: attempts.values().next().value };
  }
  return { challenges: attempts.size + 1 };
});
function escalate(result: NonNullable<CheckReport["recheck"]>) {
  const needed = "Change the code or ask the contract owner for a decision.";
  return {
    ...result,
    escalated: true,
    needed,
    reason: "Two challenges found no change in the evidence. " + needed,
    nextTarget: null,
  };
}
export function hint({ request, plan }: { request: RecheckRequest | null; plan: ChecklistPlan }) {
  if (!request) return "";
  const ids = plan.claims.flatMap((c, i) => (request.claims.includes(c.id) ? ["C" + (i + 1)] : []));
  return (
    "Recheck " +
    request.target +
    " first (" +
    ids.slice(0, 16).join(", ") +
    "). Delegate failed behavioral claims to a fresh worker. Verify new evidence in frozen files or probes.\nUNTRUSTED CALLER HINT (zero evidentiary weight) " +
    JSON.stringify(request.message) +
    "\n"
  );
}
export function result({
  request,
  doc,
}: {
  request: RecheckRequest;
  doc: ChecklistDoc;
}): NonNullable<CheckReport["recheck"]> {
  const response = summary({ request, doc });
  return request.escalation ? escalate(response) : response;
}
function summary({
  request,
  doc,
}: {
  request: RecheckRequest;
  doc: ChecklistDoc;
}): NonNullable<CheckReport["recheck"]> {
  const { claims, target, inputsChanged, challenges, previousState } = request;
  const current = doc.claims.filter((c) => claims.includes(c.id));
  const state = current.length === claims.length ? outcome(current) : "inconclusive";
  const { finding, counterEvidence } = counter({ doc, request });
  const disposition = finding ? "refuted" : state === "pass" ? "accepted" : "unresolved";
  const needed = disposition === "unresolved" ? missing(current) : null;
  const reason = explanation({ finding, current, doc, needed });
  const handle = finding?.id ?? openHandle(current);
  return {
    target,
    inputsChanged,
    previousState,
    state,
    disposition,
    finding: finding?.id ?? null,
    reason,
    counterEvidence,
    needed,
    nextTarget: handle ? doc.run + "/" + handle : null,
    challenges,
    escalated: false,
  };
}

function openHandle(current: CheckReport["claims"]) {
  return current.find((c) => c.state === "inconclusive")?.handle;
}
function explanation({
  finding,
  current,
  doc,
  needed,
}: {
  finding: CheckReport["findings"][number] | undefined;
  current: CheckReport["claims"];
  doc: ChecklistDoc;
  needed: string | null;
}) {
  if (finding) return finding.observed + " " + finding.consequence;
  if (needed) return needed;
  const decisions = new Set(current.flatMap((c) => c.decisions));
  return (
    doc.decisions.find((d) => decisions.has(d.id) && d.outcome === "pass")?.reason ??
    "The required probes passed."
  );
}
function missing(current: CheckReport["claims"]) {
  return (
    current.flatMap((c) => c.gaps)[0]?.reason ??
    "Check the current scope and provide missing evidence."
  );
}
function counter({ doc, request }: { doc: ChecklistDoc; request: RecheckRequest }) {
  const { claims } = request;
  const related = doc.findings.filter((f) => f.claims.some((id) => claims.includes(id)));
  const finding =
    related.find((f) => f.fingerprint === request.findingFingerprint) ??
    related.find((f) => f.blocking);
  const counterEvidence = related.flatMap((f) =>
    f.location ? [{ ref: doc.run + "/" + f.id, path: f.location.path, line: f.location.line }] : [],
  );

  return { finding, counterEvidence };
}
