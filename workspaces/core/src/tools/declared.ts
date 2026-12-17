import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { fingerprint, Path, project, type Snapshot } from "../snapshot/index.ts";
import type { Argv, Binding, PlanClaim, Project, Subject, View } from "../contracts/index.ts";
import { invalid, toolsError, validate } from "./errors.ts";
import type { Invocation } from "./diagnostics.ts";
import { Text, Position, type Output } from "./diagnostics.ts";
import type { Diagnostic } from "./receipt.ts";
import { coverage } from "./coverage.ts";

type Bound = Extract<Binding, { kind: "declared" }>;
function command(argv: Argv, cwd: string, files: readonly string[]): Argv | null {
  const [runtime, script, ...args] = argv;
  if (!script || !safe(script)) return null;
  if (!files.includes(posix.join(cwd, script))) return null;
  if (runtime === "bun" && /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(script))
    return ["bun", "--no-install", "--no-env-file", script, ...args];
  if (runtime === "node" && /\.[cm]?js$/u.test(script)) return argv;
  if (["python3", "python"].includes(runtime) && script.endsWith(".py"))
    return [runtime, "-B", script, ...args];
  return null;
}

export const checker = Effect.fn("tenet.tools.checker")(function* (
  policy: View,
  code: Snapshot,
  binding: Bound,
) {
  const { files, cwd, implementation } = binding;
  const argv = command(binding.command, cwd, files);
  if (!argv) return yield* invalid("Unapproved checker command");
  const from = policy.snapshot;
  const inputs = files.map((path) => ({ path, entry: from.file(path) }));
  if (fingerprint(["checker/2", inputs]) !== implementation)
    return yield* invalid("Checker digest mismatch");
  for (const { entry, path } of inputs) {
    if (
      !entry ||
      entry.mode === "symlink" ||
      (yield* policy.graph.role(path)).value.role === "generated"
    )
      return yield* invalid("Invalid checker input " + path);
  }
  const snapshot = yield* project(
    code,
    inputs.map((input) => ({ ...input, from })),
  );
  const paths = snapshot
    .glob("**/*")
    .filter((p) => cwd === "." || p.startsWith(cwd + "/") || files.includes(p));
  return {
    snapshot,
    files: paths,
    argv,
    cwd,
    checker: implementation,
    count: 0,
  } satisfies Invocation;
}, Effect.mapError(toolsError));

export const declaredInvocation = Effect.fnUntraced(function* (
  project: Project,
  claim: PlanClaim,
  subjects: readonly Subject[],
) {
  if (!subjects.length || claim.disposition === "gap")
    return yield* invalid(claim.reason ?? "Missing governed checker subjects");
  const { binding, cell } = claim;
  if (binding.kind !== "declared") return yield* invalid("Missing declared binding");
  const policy = cell.startsWith("base/") ? project.base : project.head;
  const code = cell.endsWith("/head") ? project.head : project.base;
  for (const view of [policy, project.base]) {
    if (!approved(view, claim, binding))
      return yield* invalid("Checker not approved by base policy for " + claim.clause);
  }
  return yield* checker(policy, code.snapshot, binding);
});

const defect = Schema.Struct({
  path: Path,
  line: Position,
  column: Position,
  anchor: Text,
  code: Text,
  observed: Text,
  expected: Text,
  consequence: Text,
  guidance: Text,
  severity: Schema.optionalKey(Schema.Literals(["error", "warning", "info"])),
  message: Schema.optionalKey(Text),
});
function anchorOf({ severity = "error", anchor }: typeof defect.Type) {
  return severity + ":" + anchor;
}
const tests = Schema.optionalKey(Schema.Array(Text).check(Schema.isUnique()));
const attestation = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ ok: Schema.Literal(true), tests }),
    Schema.Struct({ ok: Schema.Literal(false), tests, defects: Schema.NonEmptyArray(defect) }),
  ]),
);
const verified = Effect.fnUntraced(function* (inv: Invocation, d: typeof defect.Type) {
  const { line, column } = d;
  const path = inv.files.includes(d.path) ? d.path : posix.join(inv.cwd, d.path);
  const entry = inv.snapshot.file(path);
  if (!entry || !inv.files.includes(path) || entry.mode === "symlink")
    return yield* invalid("Unverified diagnostic path");
  const bytes = yield* inv.snapshot.bytes(entry.hash);
  const text = yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: () => invalid("Invalid diagnostic source"),
  });
  const row = text.split(/\r\n?|\n/u)[line - 1];
  if (row === undefined || column > row.length + 1)
    return yield* invalid("Invalid diagnostic position");
  return { path, line, column, endLine: line, endColumn: column };
});

export const declaredOutput = Effect.fn("tenet.tools.declaredOutput")(function* (
  inv: Invocation,
  subjects: readonly Subject[],
  out: Output,
) {
  const raw = yield* validate(attestation, out.stdout);
  if (!validExit(raw.ok, out)) return yield* invalid("Inconsistent checker exit or stderr");
  const focused = subjects.filter((m) => m.role === "hazard");
  const tests = new Set(raw.tests ?? []);
  if ([...tests].some((t) => !focused.some((m) => m.id === t)))
    return yield* invalid("Unknown test identity");
  const diagnostics: Diagnostic[] = [];
  for (const d of raw.ok ? [] : raw.defects) {
    const location = yield* verified(inv, d);
    const matches = subjects.filter((m) => m.target === location.path || m.path === location.path);
    if (!matches.length) return yield* invalid("Diagnostic outside governed subjects");
    const { code, observed, expected, consequence, guidance } = d;
    for (const m of matches) {
      if (m.role === "hazard" && !tests.has(m.id)) continue;
      diagnostics.push({
        subject: m.id,
        location,
        code,
        anchor: anchorOf(d),
        observed,
        expected,
        consequence,
        guidance,
      });
    }
  }
  return coverage(
    subjects.map((m) => m.id),
    subjects.map((m) => {
      const matching = diagnostics.filter((d) => d.subject === m.id);
      const gaps = [];
      if (m.role === "hazard" && !tests.has(m.id)) gaps.push("Missing test " + m.id);
      if (!raw.ok && !matching.length) gaps.push("Unproven checker result for " + m.id);
      return { id: m.id, diagnostics: matching, gaps };
    }),
  );
}, Effect.mapError(toolsError));

function approved(view: View, claim: PlanClaim, binding: Bound) {
  const owner = view.policy.contracts.find((c) => c.id === claim.row);
  const clause = owner?.clauses.find((c) => c.id === claim.clause);
  return (
    owner &&
    clause &&
    binding.cwd === (owner.root || ".") &&
    clause.implementation === binding.implementation &&
    JSON.stringify(clause.command) === JSON.stringify(binding.command) &&
    JSON.stringify(binding.files) === JSON.stringify(clause.checkFiles)
  );
}

function validExit(ok: boolean, out: Output) {
  return !out.stderr.trim() && (out.code === 0 || (!ok && out.code === 1));
}

function safe(script: string) {
  return (
    !script.startsWith("-") &&
    Schema.is(Path)(posix.normalize(script)) &&
    !script.split("/").includes("..")
  );
}
