import { posix } from "node:path";
import { applicableClauses } from "../policy/scope-membership.ts";
import { compileScope } from "../policy/scope.ts";
import type { Contract } from "../policy/policy-schema.ts";
import { compare } from "../policy/policy-values.ts";

type Rank = {
  contract: Contract;
  exact: boolean;
  prefix: number;
  wildcards: number;
  depth: number;
  broad: boolean;
  affinity: number;
  clauses: string[];
};

export function specificity(a: Rank, b: Rank) {
  return (
    Number(b.exact) - Number(a.exact) ||
    b.depth - a.depth ||
    b.prefix - a.prefix ||
    a.wildcards - b.wildcards
  );
}

function defaultPattern(glob: string) {
  return /^(?:\*\*\/)?(?:\*\*?|\*\.(?:[cm]?[jt]sx?|pyi?|rs|go|\{[\w,]+\}))$/u.test(glob);
}

function words(value: string) {
  return value
    .replaceAll(/([a-z])([A-Z])/gu, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/u);
}

const generic = new Set([
  "test",
  "spec",
  "index",
  "src",
  "domain",
  "handler",
  "lib",
  "app",
  "main",
  "service",
]);
export function titleOf(contract: Contract) {
  const title = contract.sections.find((s) => s.kind === "title");
  if (!title) return contract.id;
  const line = contract.source.split(/\r\n?|\n/u)[title.range.startLine - 1];
  return line?.replace(/^\s*#\s+/u, "").trim() || contract.id;
}

function relevance(path: string, contract: Contract) {
  const stem = posix.basename(path).split(".")[0] ?? "";
  const tokens = words(stem);
  const folder = posix.basename(posix.dirname(path)).toLowerCase();
  function score(value: string) {
    const terms = new Set(words(value));
    const matches = (token: string) => token.length > 2 && !generic.has(token) && terms.has(token);
    return (
      Number(matches(folder)) + tokens.reduce((n, t, i) => n + (matches(t) ? (i ? 2 : 4) : 0), 0)
    );
  }
  const title = titleOf(contract);
  const clauses = applicableClauses({ contract, path })
    .map(({ id, text }) => ({
      id,
      affinity: score(id.split("#")[1] + " " + text.split("\n", 1)[0]),
    }))
    .sort((a, b) => b.affinity - a.affinity);
  const declared = contract.entries?.capabilities?.some(
    (dir) =>
      path.startsWith(dir + "/") ||
      (posix.dirname(dir) === posix.dirname(path) && stem.startsWith(posix.basename(dir) + "-")),
  );
  const affinity =
    Number(!!declared) * 10 + score(contract.id + " " + title) + (clauses[0]?.affinity ?? 0);
  return { affinity, clauses: clauses.map((c) => c.id) };
}

function best(contract: Contract, path: string) {
  const scope = compileScope(contract);
  if (!scope.matches(path)) return;
  const domain = relevance(path, contract);
  let result: Rank | undefined;
  for (const pattern of scope.patterns) {
    if (pattern.kind === "exclude" || !pattern.matches(path)) continue;
    const { glob, prefix } = pattern;
    const wildcards = glob.split("/").filter((part) => /[*?{[]/u.test(part)).length;
    const rank = {
      contract,
      ...domain,
      exact: !wildcards && path === prefix,
      prefix: prefix.length,
      wildcards,
      depth: contract.root ? contract.root.split("/").length : 0,
      broad: defaultPattern(glob),
    };
    if (!result || specificity(rank, result) < 0) result = rank;
  }
  return result;
}

export function rankContracts({
  contracts,
  path,
}: {
  contracts: readonly Contract[];
  path: string;
}) {
  const matches: Rank[] = [];
  for (const contract of contracts) {
    const rank = best(contract, path);
    if (rank) matches.push(rank);
  }
  return matches;
}

export function guidance(matches: Rank[], neighbors: ReadonlySet<string>) {
  const nearby = (r: Rank) => neighbors.has(r.contract.id);
  const ordered = matches.toSorted(
    (a, b) =>
      specificity(a, b) ||
      b.affinity - a.affinity ||
      Number(nearby(b)) - Number(nearby(a)) ||
      compare(a.contract.id, b.contract.id),
  );
  const localContracts: string[] = [];
  const defaultContracts: string[] = [];
  for (const rank of ordered) {
    if (rank.broad && !rank.affinity && !nearby(rank)) defaultContracts.push(rank.contract.id);
    else if (localContracts.length < 5) localContracts.push(rank.contract.id);
  }
  return { localContracts, defaultContracts, clauses: ordered.flatMap((r) => r.clauses) };
}
