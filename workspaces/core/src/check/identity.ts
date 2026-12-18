import { Schema as S } from "effect";
import { Digest, fingerprint, type Json } from "../snapshot/index.ts";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import { Limits, type Menu } from "../tools/index.ts";
export const Choice = S.Struct({
  provider: S.NonEmptyString,
  modelId: S.NonEmptyString,
  effort: S.NonEmptyString,
});
export type Choice = typeof Choice.Type;

export const Verifier = S.Struct({
  engine: Digest,
  skills: Digest,
  tools: Digest,
  settings: Digest,
  trust: Digest,
  coordinator: Choice,
  worker: Choice,
});
export type Verifier = typeof Verifier.Type;

const target = S.String.check(S.isPattern(/^R[1-9]\d*\/[FC][1-9]\d*$/u));
export const RecheckBinding = S.Struct({
  sourceRun: S.NonEmptyString,
  sourceManifest: Digest,
  target,
  messageDigest: Digest,
  claims: S.Array(Digest),
  findingFingerprint: S.NullOr(Digest),
  inputs: Digest,
});
export type RecheckBinding = typeof RecheckBinding.Type;
export function boundDigest({
  inputs,
  binding,
}: {
  inputs: Digest;
  binding?: RecheckBinding | undefined;
}) {
  return binding ? fingerprint(["recheck/1", inputs, binding]) : inputs;
}
export const Request = S.Struct({
  reply: S.optionalKey(S.Struct({ target, message: S.String })),
  root: S.NonEmptyString,
  base: S.NullOr(S.NonEmptyString),
  scope: S.Literals(["changed", "all"]),
  fresh: S.Boolean,
  limits: Limits,
});
export type Request = typeof Request.Type;

export function requestDigest(
  project: Project,
  plan: ChecklistPlan,
  menu: Menu,
  verifier: Verifier,
  limits: Limits,
  audit?: Digest,
) {
  const { baseSha, headSha, base, head } = project.revision;
  return frozenDigest(
    {
      baseSha,
      headSha,
      base: base.id,
      head: head.id,
      seed: project.seed?.snapshot.id ?? null,
      policy: { base: project.base.policy.digest, head: project.head.policy.digest },
      plan: plan.id,
      scope: plan.scope,
    },
    menu,
    verifier,
    limits,
    audit,
  );
}
export function identity(request: Digest, fresh: boolean) {
  return fingerprint(["resume/2", request, fresh]);
}
export function bytes(value: Json): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify(value, (key, item: unknown) => {
      void key;
      return item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : item;
    }),
  );
}

export function frozenDigest(
  record: Pick<
    import("./types.ts").CheckReport,
    "baseSha" | "headSha" | "base" | "head" | "seed" | "plan" | "policy" | "scope"
  >,
  menu: Menu,
  verifier: typeof import("./archived.ts").StoredVerifier.Type,
  limits: Limits,
  audit?: Digest,
) {
  const { baseSha, headSha, base, head, seed, policy, plan, scope } = record;
  return fingerprint([
    "request/2",
    verifier.trust,
    baseSha,
    headSha,
    base,
    head,
    seed,
    policy,
    plan,
    menu.digest,
    verifier,
    limits,
    scope,
    ...(audit ? [audit] : []),
  ]);
}

export function auditDigest(
  receipt: { history: Digest | null; rubric: Digest; sampler: Digest; tasks: readonly Digest[] },
  samples: Digest,
) {
  const { history, rubric, sampler, tasks } = receipt;
  return fingerprint(["audit/1", history, rubric, sampler, samples, tasks]);
}
export const Proofs = S.Struct({
  recheck: S.optionalKey(RecheckBinding),
  sources: S.optionalKey(S.Array(Digest)),
  trust: Digest,
  limits: Limits,
  base: Digest,
  head: Digest,
  seed: S.NullOr(Digest),
  policy: S.Struct({ base: Digest, head: Digest }),
  verifier: Digest,
});
export type Proofs = typeof Proofs.Type;
