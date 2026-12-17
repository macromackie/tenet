import { isDeepStrictEqual } from "node:util";
import { Effect, Schema } from "effect";
import { Digest, Path, hashBytes } from "../snapshot/index.ts";
import { invalid, validationError } from "./errors.ts";
import type { ToolsError } from "./errors.ts";
import { checks } from "./catalog.ts";
const sensitive =
  /(?:\b(?:authorization|cookie|[\w-]*(?:token|password|secret|api[_-]?key))["']?\s*[:=]\s*[^\n]+|\b(?:Bearer\s+|sk-|gh[pousr]_|github_pat_|xox[baprs]-)[^\s"']+|-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*)/giu;
const scratch = /\/(?:[^\s/]+\/)*tenet-view-[\w-]+\//gu;
export function sanitize(text: string) {
  return text
    .replace(sensitive, "[redacted]")
    .replace(scratch, "/isolated/")
    .replace(/(?![\n\t])\p{Cc}/gu, " ");
}
const text = Schema.NonEmptyString;
const position = Schema.Int.check(Schema.isGreaterThan(0));
export const Artifact = Schema.Struct({
  digest: Digest,
  kept: Schema.Natural,
  total: Schema.Natural,
  truncated: Schema.Boolean,
  redacted: Schema.Boolean,
}).check(Schema.makeFilter((a) => a.kept <= a.total && a.truncated === a.kept < a.total));
export type Artifact = typeof Artifact.Type;
export const Location = Schema.Struct({
  path: Path,
  line: position,
  column: position,
  endLine: position,
  endColumn: position,
}).check(
  Schema.makeFilter((p) => p.endLine > p.line || (p.endLine === p.line && p.endColumn >= p.column)),
);
export type Location = typeof Location.Type;
export const Diagnostic = Schema.Struct({
  code: text,
  location: Schema.NullOr(Location),
  anchor: text,
  subject: text,
  observed: text,
  expected: text,
  consequence: text,
  guidance: text,
});
export type Diagnostic = typeof Diagnostic.Type;
const ids = Schema.Array(text).check(
  Schema.makeFilter((list) => list.every((s, i) => s > (list[i - 1] ?? ""))),
);
export const ComputationDisposition = Schema.Literals([
  "complete",
  "deterministic-limitation",
  "missing-prerequisite",
  "interrupted",
  "invalid",
]);
export type ComputationDisposition = typeof ComputationDisposition.Type;
const Basis = Schema.Literals(["absent", "worsened", "equivalent", "inconclusive"]);
export type Basis = typeof Basis.Type;

const body = Schema.Struct({
  schema: Schema.Literal("tenet.probe/2"),
  key: Digest,
  adapter: text,
  version: text,
  implementation: Digest,
  identity: text,
  inputs: Digest,
  targets: ids,
  covered: ids,
  exit: Schema.NullOr(Schema.Int),
  result: Schema.Literals(["pass", "fail", "gap"]),
  // Legacy gaps have no disposition and cannot establish a deterministic limitation.
  disposition: Schema.optionalKey(ComputationDisposition),
  diagnostics: Schema.Array(Diagnostic),
  baseline: Schema.optionalKey(Schema.Struct({ key: Digest, occurrences: Schema.Array(Digest) })),
  comparisons: Schema.optionalKey(Schema.Array(Basis)),
  inheritedDiagnostics: Schema.optionalKey(Schema.Array(Diagnostic)),
  gaps: Schema.Array(text),
  macroSites: Schema.optionalKey(Schema.Array(Schema.Struct({ id: Digest, reason: text }))),
  stdout: Schema.NullOr(Artifact),
  stderr: Schema.NullOr(Artifact),
});
function validDebt(r: typeof body.Type, targets: Set<string>) {
  if (
    r.inheritedDiagnostics &&
    (!checks.has(r.adapter) ||
      r.exit !== null ||
      r.inheritedDiagnostics.some((d) => !targets.has(d.subject) || d.code !== r.adapter))
  )
    return false;
  return true;
}
function validDisposition(r: typeof body.Type) {
  if (r.disposition && (r.disposition === "complete") !== (r.gaps.length === 0)) return false;
  if (
    r.disposition === "deterministic-limitation" &&
    (!checks.has(r.adapter) || r.exit !== null || r.stdout || r.stderr)
  )
    return false;
  return true;
}
function validSites(r: typeof body.Type) {
  if (r.macroSites) {
    const gaps = new Set(r.gaps);
    if (r.macroSites.some((site) => !gaps.has(site.reason))) return false;
  }
  return true;
}
function resultOf({ diagnostics, comparisons, exit, gaps }: Outcome) {
  if (
    diagnostics.length &&
    !(exit === null && gaps.length && comparisons?.every((b) => b === "inconclusive"))
  )
    return "fail";
  return gaps.length ? "gap" : "pass";
}
function coherent(r: typeof body.Type) {
  if (r.comparisons && r.comparisons.length !== r.diagnostics.length) return false;
  if (!validDisposition(r) || !validSites(r)) return false;
  const targets = new Set(r.targets);
  if (!validDebt(r, targets)) return false;
  if (
    r.covered.some((id) => !targets.has(id)) ||
    r.diagnostics.some((d) => !targets.has(d.subject))
  )
    return false;
  if (r.result !== resultOf(r)) return false;
  if (r.gaps.length) return true;
  return complete(r);
}
function complete(r: typeof body.Type) {
  if (r.targets.length !== r.covered.length || [r.stdout, r.stderr].some((a) => a?.truncated))
    return false;
  if (r.exit === null) return r.stdout === null && r.stderr === null;
  return Boolean(r.stdout && r.stderr && (r.result !== "pass" || r.exit === 0));
}
export const ProbeReceipt = body.check(Schema.makeFilter(coherent));
export type ProbeReceipt = typeof ProbeReceipt.Type;
// Both forms are recorded diagnostics. Changed checks retain inherited
// observations separately so they cannot fail an otherwise clean probe.
export function observations(receipt: ProbeReceipt) {
  const current = receipt.diagnostics.map((diagnostic, i) => ({
    diagnostic,
    basis: receipt.comparisons?.[i] ?? ("inconclusive" as const),
  }));
  for (const diagnostic of receipt.inheritedDiagnostics ?? [])
    current.push({ diagnostic, basis: "equivalent" });
  return current;
}
export const ProbeState = Schema.Union([
  Schema.Struct({ state: Schema.Literals(["ready", "running"]) }),
  Schema.Struct({
    state: Schema.Literal("settled"),
    receipt: ProbeReceipt,
    object: Digest,
    hit: Schema.Boolean,
  }),
]);
export type ProbeState = typeof ProbeState.Type;
export type Settled = Extract<ProbeState, { state: "settled" }>;
export type ProbeStore = {
  // Return only CAS-verified receipt bytes with every referenced artifact intact.
  get(key: Digest): Effect.Effect<ProbeReceipt | null, ToolsError>;
  getMany?(keys: readonly Digest[]): Effect.Effect<ReadonlyMap<Digest, ProbeReceipt>, ToolsError>;
  put(bytes: Uint8Array): Effect.Effect<Digest, ToolsError>;
  remember(key: Digest, object: Digest): Effect.Effect<void, ToolsError>;
};
export type Header = Pick<
  ProbeReceipt,
  "key" | "adapter" | "version" | "implementation" | "identity" | "inputs" | "targets"
>;
export type Evidence = Pick<
  ProbeReceipt,
  | "covered"
  | "diagnostics"
  | "baseline"
  | "comparisons"
  | "inheritedDiagnostics"
  | "gaps"
  | "disposition"
  | "macroSites"
>;
export type Outcome = Evidence & Pick<ProbeReceipt, "stdout" | "stderr" | "exit">;

export function immutable<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

function encode(value: unknown) {
  return new TextEncoder().encode(
    JSON.stringify(value, function (key, item: unknown) {
      void key;
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      return Object.fromEntries(
        Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    }),
  );
}

function redact(d: Diagnostic): Diagnostic {
  return {
    ...d,
    observed: sanitize(d.observed),
    expected: sanitize(d.expected),
    anchor: sanitize(d.anchor),
    code: sanitize(d.code),
    consequence: sanitize(d.consequence),
    guidance: sanitize(d.guidance),
  };
}

export const persist = Effect.fn("tenet.tools.persist")(function* (
  store: ProbeStore,
  header: Header,
  outcome: Outcome,
) {
  const { diagnostics, gaps } = outcome;
  const result = resultOf(outcome);
  const receipt = immutable(
    yield* Schema.encodeEffect(ProbeReceipt)({
      ...header,
      ...outcome,
      disposition: outcome.disposition ?? (gaps.length ? "invalid" : "complete"),
      diagnostics: diagnostics.map(redact),
      ...(outcome.inheritedDiagnostics
        ? { inheritedDiagnostics: outcome.inheritedDiagnostics.map(redact) }
        : {}),
      gaps: gaps.map(sanitize),
      ...(outcome.macroSites && {
        macroSites: outcome.macroSites.map((s) => ({ ...s, reason: sanitize(s.reason) })),
      }),
      schema: "tenet.probe/2",
      result,
    }).pipe(Effect.mapError(validationError)),
  );
  const bytes = encode(receipt);
  const object = hashBytes(bytes);
  if ((yield* store.put(bytes)) !== object) return yield* invalid("Receipt object hash mismatch");
  if (reusable(receipt)) yield* store.remember(header.key, object);
  return { state: "settled", receipt, object, hit: false } satisfies Settled;
});

export function reusable(receipt: ProbeReceipt) {
  return !receipt.gaps.length || receipt.disposition === "deterministic-limitation";
}

export const lookup = Effect.fn("tenet.tools.lookup")(function* (
  raw: ProbeReceipt | null | undefined,
  header: Header,
  native: boolean,
  cap: number,
) {
  if (!raw) return null;
  const decoded = yield* Effect.result(
    Schema.decodeUnknownEffect(ProbeReceipt, { onExcessProperty: "error" })(raw),
  );
  if (decoded._tag === "Failure") return null;
  const receipt = decoded.success;
  if (!reusable(receipt) || native !== (receipt.exit !== null)) return null;
  if ([receipt.stdout, receipt.stderr].some((a) => a && a.kept > cap)) return null;
  const { key, adapter, version, implementation, identity, inputs, targets } = receipt;
  if (
    !isDeepStrictEqual({ key, adapter, version, implementation, identity, inputs, targets }, header)
  )
    return null;
  const object = hashBytes(encode(receipt));
  return { state: "settled", receipt: immutable(receipt), hit: true, object } satisfies Settled;
});
