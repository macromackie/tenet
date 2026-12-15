import { Effect, Schema } from "effect";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { corrupt, decode } from "./errors.ts";
import { RunId } from "./files.ts";

const Inventory = Schema.Struct({
  snapshot: K.Digest,
  baseSnapshot: K.Digest,
  policy: K.Digest,
});

const Detail = Schema.Struct({
  target: Schema.String,
  semantic: Schema.Boolean,
  reused: Schema.Boolean,
  reason: Schema.NullOr(Schema.String),
  evidence: Schema.NullOr(K.Digest),
  result: Schema.NullOr(K.Digest),
  dependencies: K.Digest,
  sites: Schema.Array(Schema.Struct({ mechanism: Schema.String, site: K.Digest })),
  paths: Schema.Array(Schema.String),
});

const Assessment = Schema.Struct({
  id: K.Digest,
  clause: Schema.String,
  subject: Schema.String,
  requirement: K.Digest,
  outcome: Schema.Literals(["holds", "excluded", "unverified", "violated"]),
  detail: Schema.optionalKey(Detail),
});

const Summary = Schema.Struct({
  run: RunId,
  timing: E.Timing,
  inventory: Inventory,
  assessments: Schema.Array(Assessment),
  exclusions: Schema.optionalKey(E.Exclusions),
});
export const SummaryText = Schema.fromJsonString(
  Schema.Struct({
    inventory: Inventory,
    assessments: Summary.fields.assessments,
    exclusions: Summary.fields.exclusions,
  }),
);
export const AdvisoryIndex = Schema.fromJsonString(
  Schema.Struct({
    block: K.Digest,
    run: RunId,
    timing: E.Timing,
    references: Schema.Array(Schema.Tuple([Schema.Boolean, Schema.NullOr(K.Digest)])),
  }),
);
export type VerifiedRun = typeof Summary.Type;
export type Assessment = typeof Assessment.Type;

// Timing and evidence links are run-specific even when every assessment is unchanged.
export function split({ run, timing, assessments, ...rest }: VerifiedRun) {
  const references: [boolean, K.Digest | null][] = [];
  const shared = assessments.map((item) => {
    if (!item.detail) return item;
    references.push([item.detail.reused, item.detail.evidence]);
    return { ...item, detail: { ...item.detail, reused: false, evidence: null } };
  });
  return { index: { run, timing, references }, body: { ...rest, assessments: shared } };
}

export function combine(
  { run, timing, references }: typeof AdvisoryIndex.Type,
  body: typeof SummaryText.Type,
): VerifiedRun | null {
  let position = 0;
  const assessments: Assessment[] = [];
  for (const item of body.assessments) {
    if (!item.detail) {
      assessments.push(item);
      continue;
    }
    const link = references[position++];
    if (!link) return null;
    const [reused, evidence] = link;
    assessments.push({ ...item, detail: { ...item.detail, reused, evidence } });
  }
  if (position !== references.length) return null;
  return { ...body, run, timing, assessments };
}

function sites(item: E.Proof["obligation"], failures: readonly E.Defect[]) {
  if (item.binding.kind !== "semantic") return [];
  return failures.map((failure) => {
    const mechanism = failure.code.trim();
    const anchor = failure.anchor.trim().replaceAll(/\s+/gu, " ");
    const site = E.findingFingerprint(item, { ...failure, code: mechanism, anchor });
    return { mechanism, site };
  });
}

const describe = Effect.fnUntraced(function* (
  item: E.Proof["obligation"],
  row: E.Row,
  paths: string[],
  { objects, manifest }: E.Sealed,
) {
  const evidence = row.evidence[0] ?? null;
  const trace = evidence ? (yield* decode(E.StoredProof, objects.get(evidence))).trace : null;
  return {
    target: item.target,
    semantic: item.binding.kind === "semantic",
    reused: row.reused,
    reason: row.reason ?? null,
    evidence,
    result: trace?.root.hash ?? null,
    dependencies: trace?.deps ?? manifest.inventory.snapshot,
    sites: sites(item, trace?.value.failures ?? []),
    paths,
  };
});

export const project = Effect.fnUntraced(function* (sealed: E.Sealed) {
  const { report, manifest, objects } = sealed;
  const { snapshot, baseSnapshot, policy, items } = manifest.inventory;
  const byId = new Map(items.map((item) => [item.id, item]));
  const paths = new Map<K.Digest, string[]>();
  for (const finding of report.findings) {
    const id = manifest.links[finding.id];
    if (id) paths.getOrInsertComputed(id, () => []).push(finding.path);
  }
  const assessments: Assessment[] = [];
  for (const row of report.obligations) {
    const item = byId.get(row.id);
    if (!item) return yield* corrupt("Missing verified obligation");
    if (item.cell !== "head/head") continue;
    const { id, clause, requirement, subject } = item;
    const { outcome } = row;
    const basic = { id, clause, subject, requirement, outcome };
    // Holds terminate a streak and exclusions can supersede a graduation candidate.
    if (outcome === "excluded" || outcome === "holds") {
      assessments.push(basic);
      continue;
    }
    const detail = yield* describe(item, row, paths.get(id) ?? [], {
      report,
      manifest,
      objects,
      bytes: sealed.bytes,
    });
    assessments.push({ ...basic, detail });
  }
  return {
    run: report.run,
    timing: report.timing,
    inventory: { snapshot, baseSnapshot, policy },
    assessments,
    ...(manifest.exclusions ? { exclusions: manifest.exclusions } : {}),
  };
});
