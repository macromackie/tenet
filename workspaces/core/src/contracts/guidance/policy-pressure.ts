import { Effect, Schema } from "effect";

import { production } from "../policy/ceiling-inventory.ts";
import { checkerIssues } from "../policy/checker-lookup.ts";
import type { Contract } from "../policy/policy-schema.ts";
import type { View } from "../policy/project-view.ts";
import { applicableClauses, pathsOf, type Membership } from "../policy/scope-membership.ts";
import { compare, Relative, Text } from "../policy/policy-values.ts";

const Distribution = Schema.Struct({
  files: Schema.Natural,
  median: Schema.NullOr(Schema.Number),
  p95: Schema.NullOr(Schema.Natural),
  max: Schema.NullOr(Schema.Natural),
});
type Distribution = typeof Distribution.Type;

const contribution = Schema.Struct({
  contract: Text,
  owner: Text,
  documentWords: Schema.Natural,
});
const PolicyContributor = Schema.Struct({
  ...contribution.fields,
  productionFiles: Schema.Natural,
  productionExposure: Schema.Natural,
  exposureShare: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
});

const fileSchema = Schema.Struct({
  path: Relative,
  owner: Schema.NullOr(Text),
  contracts: Schema.Natural,
  clauses: Schema.Natural,
  words: Schema.Natural,
  applicableClauseWords: Schema.optionalKey(Schema.Natural),
  contributors: Schema.Array(contribution).check(Schema.isMaxLength(3)),
}).annotate({ identifier: "GovernedFile" });
export type GovernedFile = typeof fileSchema.Type;
export const GovernedFile = Object.assign(fileSchema, { measure });

const EqualScope = Schema.Struct({
  contracts: Schema.Array(Text),
  files: Schema.Natural,
  samePatterns: Schema.Boolean,
  rank: Schema.optionalKey(Schema.Natural.check(Schema.isGreaterThan(0))),
  productionFiles: Schema.optionalKey(Schema.Natural),
  productionExposure: Schema.optionalKey(Schema.Natural),
  duplicateClauses: Schema.optionalKey(
    Schema.Array(Schema.Array(Text).check(Schema.isMinLength(2), Schema.isUnique())),
  ),
});

const BindingIssue = Schema.Struct({
  contract: Text,
  line: Schema.Natural,
  target: Text,
  reason: Schema.Literals(["missing", "changed", "unresolved"]),
});
type BindingIssue = typeof BindingIssue.Type;

export const Pressure = Schema.Struct({
  contractsPerFile: Distribution,
  clausesPerFile: Distribution,
  wordsPerFile: Distribution,
  applicableClauseWordsPerFile: Schema.optionalKey(Distribution),
  uncovered: Schema.Natural,
  identicalScopes: Schema.Array(EqualScope),
  contributors: Schema.optionalKey(Schema.Array(PolicyContributor)),
  heaviestFiles: Schema.optionalKey(Schema.Array(GovernedFile).check(Schema.isMaxLength(3))),
  bindings: Schema.Array(BindingIssue),
  gaps: Schema.Array(Text),
});
export type Pressure = typeof Pressure.Type;

function distribution(values: number[]): Distribution {
  const files = values.length;
  if (!files) return { files, median: null, p95: null, max: null };
  values.sort((a, b) => a - b);
  const lo = values[Math.floor((files - 1) / 2)] ?? 0;
  const hi = values[Math.floor(files / 2)] ?? 0;
  return {
    files,
    median: (lo + hi) / 2,
    p95: values[Math.ceil(files * 0.95) - 1] ?? null,
    max: values.at(-1) ?? null,
  };
}

function duplicateClauses(docs: Contract[]) {
  const bodies = new Map<string, string[]>();
  for (const doc of docs) {
    const bytes = Buffer.from(doc.source);
    const shared = doc.shared.map((r) => bytes.toString("utf8", r.startByte, r.endByte));
    for (const clause of doc.clauses) {
      if (clause.command && !clause.implementation) continue;
      const key = JSON.stringify([
        shared,
        clause.scope,
        clause.text,
        clause.parents,
        clause.command,
        clause.implementation,
        clause.checkFiles,
        clause.replaces,
        doc.topologyDigest,
      ]);
      bodies.getOrInsertComputed(key, () => []).push(clause.id);
    }
  }
  return [...bodies.values()]
    .filter((ids) => ids.length > 1)
    .map((ids) => ids.sort())
    .sort((a, b) => compare(a.join(), b.join()));
}

type Group = {
  files: number;
  docs: Contract[];
  productionFiles: number;
  productionExposure: number;
};
function equivalent(groups: Map<string, Group>) {
  const identical = [];
  for (const { docs, ...totals } of groups.values()) {
    if (docs.length < 2) continue;
    const patterns = new Set(docs.map((d) => JSON.stringify([d.root, d.governs.toSorted()])));
    identical.push({
      ...totals,
      contracts: docs.map((d) => d.id).sort(),
      samePatterns: patterns.size === 1,
      duplicateClauses: duplicateClauses(docs),
    });
  }
  return identical
    .sort(
      (a, b) =>
        b.productionExposure - a.productionExposure ||
        compare(a.contracts.join(), b.contracts.join()),
    )
    .map((g, i) => ({ ...g, rank: i + 1 }));
}

const bindings = Effect.fnUntraced(function* (view: View) {
  const prior = new Map(
    view.base?.policy.contracts.flatMap((doc) =>
      doc.clauses.map((c) => [c.id, c.implementation] as const),
    ),
  );
  const issues: BindingIssue[] = [];
  for (const doc of view.policy.contracts) {
    const contract = doc.id;
    for (const clause of doc.clauses) {
      const old = prior.get(clause.id);
      if (old && clause.command && old !== clause.implementation)
        issues.push({
          contract,
          line: clause.range.startLine,
          target: clause.command.join(" "),
          reason: "changed",
        });
    }
    for (const { line, target, reason } of yield* checkerIssues({ view, doc }))
      issues.push({ contract, line, target, reason });
  }
  return issues.sort(
    (a, b) => compare(a.contract, b.contract) || a.line - b.line || compare(a.target, b.target),
  );
});

function contributionFor(doc: Contract) {
  return {
    contract: doc.id,
    owner: doc.owner,
    documentWords: doc.source.match(/\S+/gu)?.length ?? 0,
  };
}
const counts = new WeakMap<Contract["clauses"][number], number>();
function clauseWords(clause: Contract["clauses"][number]) {
  return counts.getOrInsertComputed(clause, (c) => c.text.match(/\S+/gu)?.length ?? 0);
}

function measure(
  path: string,
  owner: string | null,
  docs: readonly Contract[],
  weights = new Map<string, typeof contribution.Type>(),
) {
  const contributors = docs.map((d) => weights.get(d.id) ?? contributionFor(d));
  const clauses = docs.flatMap((contract) => applicableClauses({ contract, path }));
  let nearest: Contract | undefined;
  for (const doc of docs) if (!nearest || doc.root.length > nearest.root.length) nearest = doc;
  return {
    path,
    owner: owner ?? nearest?.owner ?? null,
    contracts: docs.length,
    clauses: clauses.length,
    applicableClauseWords: clauses.reduce((total, clause) => total + clauseWords(clause), 0),
    words: contributors.reduce((sum, c) => sum + c.documentWords, 0),
    contributors: contributors
      .sort((a, b) => b.documentWords - a.documentWords || compare(a.contract, b.contract))
      .slice(0, 3),
  };
}
function loads(scopes: readonly Membership[], paths: Iterable<string>) {
  const files = new Map<string, Contract[]>();
  for (const path of paths) files.set(path, []);
  const groups = new Map<string, Group>();
  const weights = new Map<string, typeof contribution.Type>();
  const contributors = [];
  let total = 0;
  for (const { doc, members } of scopes) {
    const c = contributionFor(doc);
    weights.set(doc.id, c);
    let productionFiles = 0;
    for (const path of members) {
      if (files.get(path)?.push(doc)) productionFiles++;
    }
    const productionExposure = productionFiles * c.documentWords;
    total += productionExposure;
    contributors.push({ ...c, productionFiles, productionExposure, exposureShare: 0 });
    if (!members.size) continue;
    const key = JSON.stringify([...members].sort());
    const group = groups.getOrInsertComputed(key, () => ({
      docs: [],
      files: members.size,
      productionFiles,
      productionExposure: 0,
    }));
    group.docs.push(doc);
    group.productionExposure += productionExposure;
  }
  for (const c of contributors) if (total) c.exposureShare = c.productionExposure / total;
  contributors.sort(
    (a, b) => b.productionExposure - a.productionExposure || compare(a.contract, b.contract),
  );
  const rows = Array.from(files, ([path, docs]) => measure(path, null, docs, weights));
  return {
    contributors,
    contractsPerFile: distribution(rows.map((r) => r.contracts)),
    clausesPerFile: distribution(rows.map((r) => r.clauses)),
    wordsPerFile: distribution(rows.map((r) => r.words)),
    applicableClauseWordsPerFile: distribution(rows.map((r) => r.applicableClauseWords)),
    uncovered: rows.filter((r) => !r.contracts).length,
    identicalScopes: equivalent(groups),
    heaviestFiles: rows
      .filter((r) => r.contracts)
      .sort((a, b) => b.words - a.words || compare(a.path, b.path))
      .slice(0, 3),
  };
}

export const pressure = Effect.fn("tenet.contracts.pressure")(function* ({
  view,
  scopes,
}: {
  view: View;
  scopes: readonly Membership[];
}) {
  const files = yield* production(view, view.policy, pathsOf(view.snapshot));
  const issues = yield* bindings(view);
  const gaps = issues
    .filter((issue) => issue.reason === "unresolved")
    .map(({ contract, target }) => contract + " cannot statically verify " + target + ".");
  if (
    !view.base &&
    view.policy.contracts.some((doc) => doc.clauses.some((clause) => clause.command))
  )
    gaps.push("No base policy for checker comparison");
  const measured = loads(scopes, files.keys());
  for (const row of measured.heaviestFiles) {
    const pkg = yield* view.graph.owner(row.path);
    if (!pkg.gaps.length && pkg.value) row.owner = pkg.value.id;
  }
  return {
    ...measured,
    bindings: issues,
    gaps,
  } satisfies Pressure;
});
