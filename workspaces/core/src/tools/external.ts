import { Effect, Scope } from "effect";
import { governed, pathsFor, type Project, type Subject } from "../contracts/index.ts";
import { directoryAliases, fingerprint, type Digest } from "../snapshot/index.ts";
import type { Use } from "./examples.ts";
import type { Diagnostic, Outcome, ProbeReceipt, ProbeStore } from "./receipt.ts";
import { invalid, toolsError } from "./errors.ts";
import { hazardInvocation, focused } from "./hazards.ts";
import { declaredInvocation } from "./declared.ts";
import { nativeInvocation, type NativeInvocation } from "./native.ts";
import { type NativePermits, launch, prepare } from "./manifest.ts";
import { allowances } from "./regressions.ts";
import { prerequisites } from "./typescript/prerequisites.ts";

type Execution = Effect.Success<ReturnType<typeof prepare>>;
type Context = {
  sandbox: Parameters<typeof prepare>[0];
  project: Project;
  limits: Parameters<typeof prepare>[4];
  store: ProbeStore;
};
type Request = { ctx: Context; exec: Execution; use: Use };

export function mount({
  ctx,
  inv,
  tool,
}: {
  ctx: Context;
  inv: NativeInvocation;
  tool: Execution["tool"];
}) {
  const links = tool === "declared" ? directoryAliases(inv.snapshot, inv.cwd) : [];
  const inputs = links.length ? { ...inv, files: [...inv.files, ...links].sort() } : inv;
  return prepare(ctx.sandbox, ctx.project.revision.root, tool, inputs, ctx.limits);
}

const previous = Effect.fnUntraced(function* ({ ctx: { project }, use }: Request) {
  const { claim, subjects } = use;
  const { binding } = claim;
  const item = subjects[0];
  if (!item) return yield* invalid("Missing baseline subject");
  const policy = claim.cell.startsWith("base/") ? project.base : project.head;
  const prior = {
    ...claim,
    cell: policy === project.base ? ("base/base" as const) : ("head/base" as const),
  };
  if (binding.kind === "native")
    return yield* nativeInvocation({ ...project.base, policy: policy.policy }, binding.tool, item);
  if (binding.kind === "declared") {
    const contract = policy.policy.contracts.find((c) => c.id === claim.row);
    if (!contract) return yield* invalid("Missing baseline contract");
    const paths = project.base.snapshot.glob("**/*").filter(governed(contract));
    const members = yield* pathsFor(project.base, policy.policy, paths);
    if (fingerprint(members) !== fingerprint(subjects))
      return yield* invalid("Checker scope changed");
    return yield* declaredInvocation(project, prior, members);
  }
  const check = [...focused(policy)].find((t) => t.subject.id === item.id);
  if (!check) return yield* invalid("Missing baseline hazard");
  return yield* hazardInvocation(project, prior, item, check.command);
});

const prepareBase = Effect.fnUntraced(function* (request: Request) {
  const { ctx, exec } = request;
  const inv = yield* previous(request);
  const base = yield* mount({ ctx, inv, tool: exec.tool });
  if (
    inv.checker !== exec.inv.checker ||
    inv.cwd !== exec.inv.cwd ||
    fingerprint(base.prepared.details) !== fingerprint(exec.prepared.details)
  )
    return yield* invalid("Different checker or workspace on baseline");
  return base;
}, Effect.mapError(toolsError));

// Line numbers locate evidence. Moving the same expression within a file
// preserves its allowance, while a different trigger has its own identity.
const occurrences = Effect.fnUntraced(function* ({
  exec,
  diagnostics,
}: {
  exec: Execution;
  diagnostics: readonly Diagnostic[];
}) {
  const { snapshot } = exec.inv;
  const files = new Map<string, string[]>();
  const keys: Digest[] = [];
  for (const { code, anchor, subject, observed, expected, consequence, location } of diagnostics) {
    if (!location) return yield* invalid("Missing diagnostic location");
    const { path, line } = location;
    const file = snapshot.file(path);
    if (!file) return yield* invalid("Missing diagnostic input " + path);
    if (!files.has(path)) {
      const bytes = yield* snapshot.bytes(file.hash);
      files.set(path, new TextDecoder().decode(bytes).split(/\r\n?|\n/u));
    }
    const trigger = files.get(path)?.[line - 1]?.trim();
    if (trigger === undefined) return yield* invalid("Invalid diagnostic line");
    keys.push(fingerprint([subject, path, code, anchor, trigger, observed, expected, consequence]));
  }
  return keys;
}, Effect.mapError(toolsError));

function unknown({ head, reason }: { head: Outcome; reason: string }): Outcome {
  return {
    ...head,
    comparisons: head.diagnostics.map(() => "inconclusive"),
    gaps: [...head.gaps, "Base: " + reason],
    disposition: "missing-prerequisite",
  };
}

export const externalWork = Effect.fnUntraced(function* (request: Request) {
  const { ctx, exec, use } = request;
  const { project, store, limits } = ctx;
  const { claim } = use;
  const headCell = claim.cell.endsWith("/head");
  const { comparisonGaps: gaps, revision } = project;
  const scope = yield* Effect.scope;
  const previous = yield* Effect.cached(
    prepareBase(request).pipe(Effect.provideService(Scope.Scope, scope)),
  );
  const key = fingerprint([
    "comparison/1",
    exec.header.key,
    claim.binding.kind === "declared" ? claim.subjects : null,
    headCell,
    claim.requirement,
    headCell && [revision.base.id, !!revision.baseSha, gaps],
  ]);
  const validate = Effect.fnUntraced(function* (receipt?: ProbeReceipt) {
    yield* exec.prepared.validate();
    if (!receipt?.baseline) return;
    const base = yield* previous;
    if (base.header.key !== receipt.baseline.key) return yield* invalid("Changed baseline inputs");
    yield* base.prepared.validate();
  }, Effect.mapError(toolsError));
  const evaluate = Effect.fnUntraced(function* (
    subjects: readonly Subject[],
  ): Effect.fn.Return<Outcome, import("./errors.ts").ToolsError, NativePermits> {
    const head = yield* launch(exec, subjects, store, limits);
    if (!headCell || !head.diagnostics.length || head.gaps.length) return head;
    if (gaps.length) return unknown({ head, reason: gaps.join(", ") });
    if (
      !revision.baseSha ||
      head.diagnostics.every((d) => d.location && !revision.base.file(d.location.path))
    )
      return { ...head, comparisons: head.diagnostics.map(() => "absent") };
    const compared = yield* Effect.result(compare({ previous, head, exec, ctx, subjects }));
    return compared._tag === "Success"
      ? compared.success
      : unknown({ head, reason: compared.failure.message });
  });
  const run = (subjects: readonly Subject[]) => {
    const outcome = evaluate(subjects);
    if (exec.tool !== "tsc" || !headCell) return outcome;
    return outcome.pipe(Effect.flatMap((result) => prerequisites(project, exec.prepared, result)));
  };
  return { header: { ...exec.header, key }, native: true, available: true, validate, run };
});

const compare = Effect.fnUntraced(function* ({
  previous,
  exec,
  head,
  subjects,
  ctx,
}: {
  previous: Effect.Effect<Execution, import("./errors.ts").ToolsError>;
  exec: Execution;
  head: Outcome;
  subjects: readonly Subject[];
  ctx: Context;
}) {
  const base = yield* previous;
  const same = base.header.key === exec.header.key;
  const before = same ? head : yield* launch(base, subjects, ctx.store, ctx.limits);
  if (before.gaps.length) return unknown({ head, reason: before.gaps.join(", ") });
  const observed = yield* occurrences({ exec, diagnostics: head.diagnostics });
  const keys = same
    ? observed
    : yield* occurrences({ exec: base, diagnostics: before.diagnostics });
  const take = allowances(keys);
  return {
    ...head,
    baseline: { key: base.header.key, occurrences: keys },
    comparisons: observed.map((k) => take([k])),
  };
});
