import { Schema as S, type Effect } from "effect";
import { Digest, Path } from "../../snapshot/index.ts";
import type { CheckError } from "../evidence/check-errors.ts";
import { CheckReport } from "./report-schemas.ts";
import { identity } from "./identity.ts";
import { ChecklistDoc, Claim } from "../checklist/checklist-document.ts";
import { ArchivedPlan, Policy } from "../../contracts/index.ts";
import { Menu, ProbeReceipt } from "../../tools/index.ts";

export const Lease = S.Struct({
  id: S.NonEmptyString,
  run: S.NonEmptyString,
  token: S.NonEmptyString,
  epoch: S.Natural,
  identity: Digest,
  previous: S.NullOr(S.NonEmptyString),
  directory: S.NonEmptyString,
  resumed: S.Boolean,
  startedMs: S.Natural,
  deadlineMs: S.Natural,
});
export type Lease = typeof Lease.Type;

export const EntryLink = S.Struct({
  conversation: S.Natural,
  entry: S.Natural,
  task: S.NullOr(S.Natural),
  call: S.NullOr(S.NonEmptyString),
  kind: S.NonEmptyString,
  worker: S.NonEmptyString,
  rows: S.Array(S.NonEmptyString),
  claims: S.Array(Digest),
  artifact: S.NullOr(Digest),
  observation: S.optionalKey(S.NonEmptyString),
  run: S.optionalKey(S.NonEmptyString),
  history: S.optionalKey(S.Struct({ run: S.NonEmptyString, manifest: Digest })),
  delivery: S.optionalKey(Digest),
  available: S.optionalKey(S.Array(Digest)),
  consultations: S.optionalKey(S.Array(Digest)),
  nested: S.optionalKey(
    S.Array(
      S.Struct({
        task: S.Natural,
        call: S.NonEmptyString,
        consultation: Digest,
      }),
    ),
  ),
});
export type EntryLink = typeof EntryLink.Type;
export const RunManifest = S.Struct({
  schema: S.Literal("tenet.run/2"),
  id: S.NonEmptyString,
  run: S.NonEmptyString,
  identity: Digest,
  requestDigest: Digest,
  previous: S.NullOr(S.NonEmptyString),
  replayedFrom: S.NullOr(S.NonEmptyString),
  packet: S.NullOr(Digest),
  started: S.Natural,
  deadline: S.Natural,
  trust: Digest,
  report: Digest,
  plan: Digest,
  base: Digest,
  head: Digest,
  seed: S.NullOr(Digest),
  policy: S.Struct({ base: Digest, head: Digest }),
  menu: Digest,
  document: Digest,
  dependencyRoots: Digest,
  proofs: Digest,
  objects: S.Array(Digest),
  origins: S.Array(S.NonEmptyString),
  entries: Digest,
  pi: S.Array(S.Struct({ path: Path, size: S.Natural, digest: Digest })),
}).check(
  S.makeFilter(
    (seal) =>
      seal.identity === identity(seal.requestDigest, false) ||
      seal.identity === identity(seal.requestDigest, true) ||
      "Unbound request",
  ),
);
export type RunManifest = typeof RunManifest.Type;

export const StoredChecklist = ChecklistDoc.check(
  S.makeFilter(
    (doc) => doc.proposals.every((proposal) => proposal.locus?.code) || "Missing causal code",
  ),
);
export const archivedChecklist = S.decodeUnknownSync(StoredChecklist, {
  onExcessProperty: "error",
});

export const Publication = S.Struct({
  doc: StoredChecklist,
  report: CheckReport,
  entries: S.Array(EntryLink),
  objects: S.Array(Digest),
  origins: S.Array(S.NonEmptyString),
  requestDigest: Digest,
  packet: S.NullOr(Digest),
  plan: Digest,
  menu: Digest,
  proofs: Digest,
  dependencyRoots: Digest,
});
export type Publication = typeof Publication.Type;

export const PriorClaim = S.Struct({
  run: S.NonEmptyString,
  claim: Claim,
  proof: Digest,
  manifest: Digest,
});
export type PriorClaim = typeof PriorClaim.Type;

export type Archive = {
  report: CheckReport;
  manifest: Digest;
  seal: RunManifest;
  pi: string | null;
  missing: readonly string[];
  get(digest: Digest): Effect.Effect<Uint8Array, CheckError>;
  links: readonly EntryLink[];
  origins: readonly string[];
};

export const records = { plan: ArchivedPlan, policy: Policy, menu: Menu, receipt: ProbeReceipt };

export const Roots = S.Struct({
  claims: S.Array(S.Struct({ id: Digest, root: Digest, record: Digest, observations: Digest })),
  rows: S.Array(S.Struct({ id: S.String, root: Digest })),
});
export type Roots = typeof Roots.Type;
