import { Schema } from "effect";
import type { Entry } from "../snapshot/index.ts";
import { extractorVersion, type SymbolRef, type RoleAssignment } from "../graph/index.ts";
import { fingerprint } from "../kernel/index.ts";
import { Text } from "./validate.ts";

const Lines = Schema.NullOr(Schema.Natural);
export const CeilingEvidence = Schema.Struct({
  nominal: Schema.Literals([300, 50]),
  seed: Lines,
  base: Lines,
  actual: Schema.Natural,
  allowed: Schema.Natural,
  role: Schema.Literals(["production", "test", "story", "tooling", "generated", "config"]),
  role_reason: Text,
  authority: Text,
});
export type CeilingEvidence = typeof CeilingEvidence.Type;

export const RatchetContext = Schema.Struct({
  evidence: CeilingEvidence,
  outcome: Schema.Literals(["holds", "debt", "violated", "unverified"]),
}).check(
  Schema.makeFilter(({ evidence, outcome }) => {
    const { nominal, seed, base, actual, allowed } = evidence;
    if (outcome === "unverified") return allowed === nominal || "Missing history cannot grant debt";
    const bound = limit(nominal, seed, base);
    return (
      (allowed === bound && outcome === verdict(actual, nominal, bound)) || "Invalid size allowance"
    );
  }),
);
function verdict(actual: number, nominal: number, allowed: number) {
  if (actual > allowed) return "violated";
  return actual > nominal ? "debt" : "holds";
}
export type RatchetContext = typeof RatchetContext.Type;

type Measurement = Omit<CeilingEvidence, "allowed" | "seed" | "base"> & {
  seed: number | null | undefined;
  base: number | null | undefined;
  headOnly?: boolean;
};

function limit(nominal: number, seed: number | null, base: number | null) {
  return Math.max(nominal, Math.min(seed ?? nominal, base ?? nominal));
}

// A missing subject (null) is new code. Missing history (undefined) cannot prove continuity.
export function calculateRatchet(input: Measurement): RatchetContext {
  const { nominal, seed, base, actual, headOnly, role, role_reason, authority } = input;
  const unknown = headOnly || seed === undefined || base === undefined;
  const allowed = unknown ? nominal : limit(nominal, seed, base);
  const evidence = {
    nominal,
    seed: seed ?? null,
    base: base ?? null,
    actual,
    allowed,
    role,
    role_reason,
    authority,
  };
  const outcome = unknown ? "unverified" : verdict(actual, nominal, allowed);
  return { evidence, outcome };
}

export type SizeSubject = {
  subject: string;
  path: string;
  nominal: 300 | 50;
  lines: number;
  key: string;
  signature: string | null;
  reason: string;
};

export function callable(symbol: SymbolRef) {
  return !symbol.erased && ["function", "method", "def", "fn"].includes(symbol.shape);
}

function binding(symbol: SymbolRef, lines: readonly string[]) {
  if (symbol.name !== "anonymous") return symbol.name;
  const prefix = lines[symbol.line - 1]?.slice(0, symbol.column - 1).trim();
  return prefix ? "callback:" + prefix : null;
}

function identity(symbol: SymbolRef, owners: (string | null)[][], lines: readonly string[]) {
  const name = binding(symbol, lines);
  const owner = JSON.stringify([owners, symbol.shape]);
  const key = name && owners.every(([, name]) => name) ? JSON.stringify([owner, name]) : "";
  const body = lines.slice(symbol.line - 1, symbol.line - 1 + symbol.lines);
  const signature =
    key && symbol.name !== "anonymous" && body.length > 1
      ? fingerprint([owner, body[0]?.replace(symbol.name, "") ?? "", ...body.slice(1)])
      : null;
  return { key, signature };
}

export function sizeKey(
  root: string,
  path: string,
  entry: Entry,
  reason: string,
  role: RoleAssignment | null,
) {
  return JSON.stringify([1, extractorVersion, root, path, entry.mode, entry.hash, reason, role]);
}

export function sizeSubjects(
  path: string,
  text: string,
  facts: { lines: number; symbols: readonly SymbolRef[] },
  reason: string,
) {
  const lines = text.split(/\r\n?|\n/u);
  const result: SizeSubject[] = [
    {
      path,
      subject: path,
      nominal: 300,
      lines: facts.lines,
      key: "file",
      signature: fingerprint(text),
      reason,
    },
  ];
  const parents: SymbolRef[] = [];
  const symbols = [...facts.symbols].sort((a, b) => a.line - b.line || a.column - b.column);
  for (const symbol of symbols) {
    if (!callable(symbol) && symbol.shape !== "class") continue;
    while (parents.some((p) => p.line + p.lines <= symbol.line)) parents.pop();
    const owners = parents.map((p) => [p.shape, binding(p, lines)]);
    parents.push(symbol);
    if (!callable(symbol)) continue;
    const { key, signature } = identity(symbol, owners, lines);
    result.push({
      path,
      subject: symbol.id,
      nominal: 50,
      lines: symbol.lines,
      key,
      signature,
      reason,
    });
  }
  return result;
}

export type Sizes = {
  files: Map<string, SizeSubject[]>;
  gaps: Set<string>;
};

function unique<T>(values: T[]) {
  return values.length === 1 ? values[0] : undefined;
}

function priorPath(path: string, before: Sizes, after: Sizes) {
  if (before.files.has(path) || before.gaps.has(path)) return path;
  const signature = after.files.get(path)?.[0]?.signature;
  if (!signature) return;
  return movedFile(signature, before, after);
}

function movedFile(signature: string, before: Sizes, after: Sizes) {
  const same = ([, rows]: [string, SizeSubject[]]) => rows[0]?.signature === signature;
  const prior = unique([...before.files].filter(same))?.[0];
  if (
    prior &&
    !after.files.has(prior) &&
    !after.gaps.has(prior) &&
    unique([...after.files].filter(same))
  )
    return prior;
  return;
}

export function predecessor(row: SizeSubject, before: Sizes, after: Sizes) {
  const path = priorPath(row.path, before, after);
  if (!path || !row.key) return null;
  if (before.gaps.has(path)) return undefined;
  const old = before.files.get(path) ?? [];
  const current = after.files.get(row.path) ?? [];
  const same = (s: SizeSubject) => s.key === row.key;
  const matches = old.filter(same);
  const candidates = current.filter(same);
  if (matches.length === 1 && candidates.length === 1) return matches[0];
  if (!matches.length && candidates.length === 1) return renamedFunction(row, old, current);
  return repeated(row, matches, candidates);
}

function repeated(row: SizeSubject, matches: SizeSubject[], candidates: SizeSubject[]) {
  // Repeated calls to the same API can share a display name. Require
  // a one-to-one body match on both sides, independent of source order.
  if (!row.signature) return null;
  const identical = (s: SizeSubject) => s.signature === row.signature;
  if (!unique(candidates.filter(identical))) return null;
  return unique(matches.filter(identical)) ?? null;
}

function renamedFunction(row: SizeSubject, old: SizeSubject[], current: SizeSubject[]) {
  if (!row.signature || row.nominal === 300) return null;
  const signature = (s: SizeSubject) => s.signature === row.signature;
  const renamed = unique(old.filter(signature));
  if (!renamed || !unique(current.filter(signature))) return null;
  if (current.some((s) => s.key === renamed.key)) return null;
  return renamed;
}

export function history(row: SizeSubject, seed: Sizes | null, base: Sizes | null, head: Sizes) {
  if (!base) return { seed: undefined, base: undefined };
  const prior = predecessor(row, base, head);
  if (!seed) return { seed: undefined, base: prior ? prior.lines : prior };
  if (!prior) return { seed: prior, base: prior };
  const original = predecessor(prior, seed, base);
  return { seed: original ? original.lines : original, base: prior.lines };
}
