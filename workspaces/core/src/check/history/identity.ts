import type { CheckReport } from "./report-schemas.ts";
import { Schema as S } from "effect";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import type { Project, ChecklistPlan } from "../../contracts/index.ts";
import { Limits, type Menu } from "../../tools/index.ts";
import type { Verifier } from "../evidence/verifier.ts";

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
  return frozenDigest({
    record: {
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
  });
}
export function identity(request: Digest, fresh: boolean) {
  return fingerprint(["resume/2", request, fresh]);
}

export function frozenDigest({
  record,
  menu,
  verifier,
  limits,
  audit,
}: {
  record: Pick<
    CheckReport,
    "baseSha" | "headSha" | "base" | "head" | "seed" | "plan" | "policy" | "scope"
  >;
  menu: Menu;
  verifier: Verifier;
  limits: Limits;
  audit?: Digest | undefined;
}) {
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

export const Proofs = S.Struct({
  recheck: S.optionalKey(RecheckBinding),
  sources: S.Array(Digest),
  trust: Digest,
  limits: Limits,
  base: Digest,
  head: Digest,
  seed: S.NullOr(Digest),
  policy: S.Struct({ base: Digest, head: Digest }),
  verifier: Digest,
});
export type Proofs = typeof Proofs.Type;
