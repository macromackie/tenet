import { Effect, Schema } from "effect";
import { fingerprint } from "../snapshot/index.ts";
import { production } from "./adoption.ts";
import { checkerIssues } from "./checker-lookup.ts";
import type { Contract } from "./policy.ts";
import type { View } from "./project.ts";
import { pathsOf, type Membership } from "./stale.ts";
import { compare, Text } from "./validate.ts";

export const Distribution = Schema.Struct({
  files: Schema.Natural,
  median: Schema.NullOr(Schema.Number),
  p95: Schema.NullOr(Schema.Natural),
  max: Schema.NullOr(Schema.Natural),
});
export type Distribution = typeof Distribution.Type;

export const EqualScope = Schema.Struct({
  contracts: Schema.Array(Text),
  files: Schema.Natural,
  samePatterns: Schema.Boolean,
});
export type EqualScope = typeof EqualScope.Type;

export const BindingIssue = Schema.Struct({
  contract: Text,
  line: Schema.Natural,
  target: Text,
  reason: Schema.Literals(["missing", "changed", "unresolved"]),
});
export type BindingIssue = typeof BindingIssue.Type;

export const Pressure = Schema.Struct({
  contractsPerFile: Distribution,
  clausesPerFile: Distribution,
  wordsPerFile: Distribution,
  uncovered: Schema.Natural,
  identicalScopes: Schema.Array(EqualScope),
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

type Group = { paths: string[]; contracts: string[]; patterns: Set<string> };

function groupScope({
  groups,
  doc,
  members,
}: {
  groups: Map<string, Group[]>;
  doc: Contract;
  members: ReadonlySet<string>;
}) {
  if (!members.size) return;
  const paths = [...members].sort();
  const bucket = groups.getOrInsertComputed(fingerprint(paths), () => []);
  let group = bucket.find(
    (g) => g.paths.length === paths.length && g.paths.every((path, i) => paths[i] === path),
  );
  if (!group) {
    group = { paths, contracts: [], patterns: new Set() };
    bucket.push(group);
  }
  group.contracts.push(doc.id);
  group.patterns.add(JSON.stringify([doc.root, doc.governs.toSorted()]));
}

function equivalent(groups: Map<string, Group[]>) {
  const identical: EqualScope[] = [];
  for (const { contracts, paths, patterns } of [...groups.values()].flat()) {
    if (contracts.length > 1)
      identical.push({
        contracts: contracts.sort(),
        files: paths.length,
        samePatterns: patterns.size === 1,
      });
  }
  return identical;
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

function loads({ scopes, paths }: { scopes: readonly Membership[]; paths: Iterable<string> }) {
  const files = new Map<string, { contracts: number; clauses: number; words: number }>();
  for (const path of paths) files.set(path, { contracts: 0, clauses: 0, words: 0 });
  const groups = new Map<string, Group[]>();
  for (const { doc, members } of scopes) {
    groupScope({ groups, doc, members });
    const words = doc.source.trim().split(/\s+/u).length;
    for (const path of members) {
      const load = files.get(path);
      if (!load) continue;
      load.contracts++;
      load.clauses += doc.clauses.length;
      load.words += words;
    }
  }
  const rows = [...files.values()];
  return {
    contractsPerFile: distribution(rows.map((r) => r.contracts)),
    clausesPerFile: distribution(rows.map((r) => r.clauses)),
    wordsPerFile: distribution(rows.map((r) => r.words)),
    uncovered: rows.filter((r) => !r.contracts).length,
    identicalScopes: equivalent(groups),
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
  return {
    ...loads({ scopes, paths: files.keys() }),
    bindings: issues,
    gaps,
  } satisfies Pressure;
});
