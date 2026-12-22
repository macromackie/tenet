import {
  semanticStandard,
  semanticChanges,
  type PlanClaim,
  type Side,
  type Project,
  Standard,
  testImpact,
  type Automation,
} from "../../contracts/index.ts";
import { Context, Effect, Schema } from "effect";
import { Digest } from "../../snapshot/index.ts";
import { isDeepStrictEqual } from "node:util";
import type { Span } from "../../graph/index.ts";

type TestDelta = Effect.Success<ReturnType<typeof testImpact>>;
function location(at: Span) {
  return at.path + ":" + at.line;
}

function formatCuration(delta: TestDelta) {
  const lines = [
    "Test curation",
    `Tests +${delta.added} / −${delta.removed} · Assertions +${delta.assertionsAdded} / −${delta.assertionsRemoved}`,
  ];
  for (const pair of delta.weakened.slice(0, 3)) {
    lines.push(location(pair.after.at) + " · " + pair.before.matcher + " → " + pair.after.matcher);
  }
  for (const loss of delta.lost.slice(0, 3)) {
    const next = loss.survivor ? location(loss.survivor.at) : "no matching assertion found";
    lines.push(location(loss.before.at) + " → " + next);
  }
  return [...lines, ...questions(delta)].join("\n");
}
function questions(delta: TestDelta) {
  const lines: string[] = [];
  if (delta.lost.length || delta.deleted.length)
    lines.push("Which surviving check protects the original guarantee?");
  if (delta.added || delta.assertionsAdded)
    lines.push("What failure would escape the nearest existing test?");
  if (delta.snapshotsChanged.length)
    lines.push(
      "Which behavior explains the snapshot changes in " +
        delta.snapshotsChanged.slice(0, 3).join(", ") +
        "?",
    );
  if (delta.retries.length) lines.push("Which failure could the additional retries hide?");
  if (delta.gaps.length) lines.push("Incomplete evidence · " + delta.gaps[0]);
  return lines;
}

export const curation = Effect.fn("tenet.check.curation")(function* (project: Project) {
  const delta = yield* testImpact(project.base, project.head, project.revision.changes);
  delta.gaps.push(...project.comparisonGaps);
  const context = formatCuration(delta);
  return { delta, context };
});

function describe(fact: { at: Span; kind: string; name: string }) {
  return location(fact.at) + " · " + fact.kind + " " + fact.name;
}

const prompts = Effect.fnUntraced(function* (project: Project, claim: PlanClaim) {
  if (claim.clause === "universal@3#durable-tests") {
    const { context } = yield* curation(project);
    return (
      context +
      "\nCheck failure, overlap, stability and preservation. Cite both assertions before claiming redundancy."
    );
  }
  const { configuration, ownership, gaps } = yield* semanticChanges(project.base, project.head);
  const lines = [];
  if (claim.clause === "universal@3#configuration-lifecycle") {
    lines.push(
      "New switches and compatibility paths",
      ...configuration.added.slice(0, 6).map(describe),
    );
    for (const item of configuration.unconsumed.slice(0, 3))
      lines.push("No reader located · " + describe(item));
  } else {
    lines.push("Possible forwarding layers", ...ownership.wrappers.slice(0, 5).map(describe));
    for (const group of ownership.duplicates.slice(0, 3))
      lines.push("Compare " + group.slice(0, 3).map(describe).join(" and "));
  }
  if (gaps.length) lines.push("Incomplete evidence · " + gaps[0]);
  return lines.join("\n");
});

export const StandardSummary = Schema.Struct({
  standard: Schema.NonEmptyString,
  adoption: Schema.Array(Standard.fields.id),
  requirement: Digest,
  triggers: Digest,
  deleted: Schema.Array(Schema.NonEmptyString).check(Schema.isMaxLength(5)),
  context: Schema.String.check(Schema.isMaxLength(3000)),
});
export type StandardSummary = typeof StandardSummary.Type;
export class StandardEvidence extends Context.Service<
  StandardEvidence,
  {
    get(project: Project, claim: Digest): Effect.Effect<StandardSummary | undefined>;
  }
>()("tenet/check/StandardEvidence") {}

export const standardEvidence = Effect.fn("tenet.check.standardEvidence")(function* (
  project: Project,
  claim: PlanClaim,
  side: Side,
) {
  const standard = semanticStandard(claim);
  if (!standard || !claim.cell.startsWith(side + "/")) return;
  const { policy } = project[side];
  const rule = policy.packs
    .flatMap((p) => p.rules)
    .find((r) => r.clause === claim.clause && r.binding === "semantic");
  if (!rule) return;
  const header = {
    standard: rule.text,
    adoption: Object.freeze([...(policy.config?.pack.use ?? [])]),
    requirement: claim.requirement,
    triggers: claim.impact,
    deleted: Object.freeze(standard.removed.slice(0, 5)),
  };
  const source = yield* Effect.serviceOption(StandardEvidence);
  if (source._tag === "Some") {
    const summary = yield* source.value.get(project, claim.id);
    if (summary && isDeepStrictEqual(summary, { ...header, context: summary.context }))
      return summary;
  }
  const context = yield* prompts(project, claim).pipe(
    Effect.catch(() =>
      Effect.succeed("Supplementary analysis unavailable. Inspect the frozen diff and source."),
    ),
  );
  return Object.freeze({ ...header, context: context.slice(0, 3000) });
});

function assertionSites(data: Automation) {
  const owners = new Map<string, Span[]>();
  for (const [path, tests] of data.tests) {
    if (!data.active.has(path)) continue;
    for (const test of tests) {
      if (test.suite || test.control) continue;
      for (const assertion of test.assertions)
        owners.getOrInsertComputed(assertion.identity, () => []).push(assertion.at);
    }
  }
  return owners.values();
}
export function overlaps(data: Automation) {
  const overlap = new Map<string, Span[]>();
  for (const sites of assertionSites(data)) {
    if (sites.length < 2) continue;
    for (const [index, site] of sites.entries()) {
      const peer = sites[index === 0 ? 1 : 0];
      if (peer) overlap.getOrInsertComputed(site.path, () => []).push(site, peer);
    }
  }
  return overlap;
}
