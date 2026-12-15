import { Effect, Schema } from "effect";
import { GraduationProposal } from "../evidence/index.ts";
import type * as K from "../kernel/index.ts";
import { decode } from "./errors.ts";
import type { Assessment, VerifiedRun } from "./advisory.ts";

type Group = {
  clause: string;
  mechanism: string;
  requirement: K.Digest;
  occurrences: Set<string>;
  subjects: Map<string, K.Digest>;
  evidence: Set<K.Digest>;
};

function collect(groups: Map<string, Group>, assessment: Assessment) {
  const { clause, requirement, subject, detail } = assessment;
  if (assessment.outcome !== "violated" || !detail?.semantic || detail.reused) return;
  const proof = detail.evidence;
  if (!proof || detail.reason) return;
  for (const { mechanism, site } of detail.sites) {
    const key = JSON.stringify([clause, mechanism]);
    const group = groups.getOrInsertComputed(key, () => ({
      clause,
      requirement,
      mechanism,
      occurrences: new Set<string>(),
      subjects: new Map<string, K.Digest>(),
      evidence: new Set<K.Digest>(),
    }));
    if (group.occurrences.has(site)) continue;
    group.occurrences.add(site);
    group.subjects.getOrInsert(subject, proof);
    group.evidence.add(proof);
  }
}

function sameReuse(newer: Assessment, older: Assessment) {
  return (
    newer.detail?.reused === true &&
    newer.outcome === "violated" &&
    newer.detail.dependencies === older.detail?.dependencies &&
    newer.detail.result === older.detail?.result
  );
}

type Inventory = VerifiedRun["inventory"];
function sameSnapshot(inventory: Inventory, latest: Inventory) {
  return inventory.policy === latest.policy && inventory.snapshot === latest.snapshot;
}

function supersedes(data: VerifiedRun["exclusions"]) {
  if (!data) return () => false;
  const index = new Map(data.subjects.map((s, i) => [s, i]));
  const groups = new Map<string, (readonly number[])[]>();
  for (const { cell, clause, subjects } of data.groups) {
    if (cell === "head/head") groups.getOrInsertComputed(clause, () => []).push(subjects);
  }
  return ({ clause, subject }: Assessment) =>
    groups.get(clause)?.some((ids) => ids.includes(index.get(subject) ?? -1));
}

function groupViolations(runs: readonly VerifiedRun[]) {
  const groups = new Map<string, Group>();
  const requirements = new Map<string, K.Digest | null>();
  const latest = runs[0]?.inventory;
  if (!latest) return groups.values();
  const seen = new Map<string, Assessment>();
  const skipped: ReturnType<typeof supersedes>[] = [];
  for (const run of runs) {
    const { inventory } = run;
    // A partial run cannot prove that dependencies of omitted subjects stayed current.
    if (!sameSnapshot(inventory, latest)) break;
    skipped.push(supersedes(run.exclusions));
    for (const assessment of run.assessments) {
      if (skipped.some((test) => test(assessment))) continue;
      const { clause, requirement, subject } = assessment;
      if (requirements.getOrInsert(clause, requirement) !== requirement) {
        requirements.set(clause, null);
        continue;
      }
      const key = JSON.stringify([clause, subject]);
      const prior = seen.get(key);
      if (prior && !sameReuse(prior, assessment)) continue;
      seen.set(key, assessment);
      collect(groups, assessment);
    }
  }
  return groups.values();
}

export function code(value: string) {
  return "`" + value.replaceAll("`", "\\u0060").replaceAll(/\s/gu, " ") + "`";
}

function example(subject: string) {
  const full = code(subject);
  if (Buffer.byteLength(full, "utf8") <= 256) return full;
  const chars = Array.from(subject);
  return code(chars.slice(0, 16).join("") + "…" + chars.slice(-16).join(""));
}

function compare(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function describe(group: Group): GraduationProposal {
  const { clause, mechanism, requirement } = group;
  // Put one proof per named subject first so the Markdown sample cites its examples.
  const pairs = [...group.subjects].sort(([a], [b]) => compare(a, b));
  const subjects = pairs.map(([subject]) => subject);
  const proofs = pairs.map(([, proof]) => proof);
  const examples = subjects.slice(0, 3).map(example).join(", ");
  const more = subjects.length > 3 ? " and " + (subjects.length - 3) + " more" : "";
  const proposal =
    `For ${code(clause)}, consider a deterministic predicate that matches the structure shared ` +
    `by the ${code(mechanism)} findings in ${examples}${more}. Require a positive test that ` +
    "flags the cited pattern and a negative test that accepts the corrected code.";
  return {
    clause,
    mechanism,
    requirement,
    subjects,
    occurrences: group.occurrences.size,
    evidence: [...new Set([...proofs, ...group.evidence])],
    proposal,
  };
}

export const graduations = Effect.fn("tenet.storage.graduations")(function* (
  runs: readonly VerifiedRun[],
) {
  const proposals: GraduationProposal[] = [];
  for (const group of groupViolations(runs)) {
    if (group.occurrences.size >= 3 && group.subjects.size >= 2) proposals.push(describe(group));
  }
  proposals.sort(
    (a, b) =>
      b.occurrences - a.occurrences ||
      compare(a.clause, b.clause) ||
      compare(a.mechanism, b.mechanism),
  );
  return yield* decode(Schema.Array(GraduationProposal), proposals);
});
