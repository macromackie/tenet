import { Context, Effect } from "effect";
import type * as C from "../contracts/index.ts";
import { checks } from "./catalog.ts";
import { existingEvidence } from "./example-scope.ts";
import {
  immutable,
  reusable,
  type Evidence,
  type Outcome,
  type Header,
  type ProbeStore,
  type Settled,
} from "./receipt.ts";
import { identifySites, type Inspection, type Check, type RegressionCheck } from "./inspection.ts";
import { invalid, toolsError, type ToolsError } from "./errors.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { withinDeadline, type Limits } from "../sandbox/index.ts";
import type { Use } from "./requirements.ts";
import { header } from "./key.ts";
import { comparison, regressions, type Comparison } from "./regressions.ts";

type Embedded = {
  run?(header: Header, prior: readonly Settled[]): Effect.Effect<Settled | null, ToolsError>;
  prerequisites?: ReadonlyMap<Digest, Settled>;
};
export const EmbeddedExecution = Context.Reference<Embedded>("tenet/tools/EmbeddedExecution", {
  defaultValue: () => ({}),
});

type RemoteRequest = {
  run: NonNullable<Embedded["run"]>;
  header: Header;
  prior: readonly Settled[];
  store: ProbeStore;
};
export const remoteProbe = Effect.fnUntraced(function* ({
  run,
  header,
  prior,
  store,
}: RemoteRequest) {
  const remote = yield* withinDeadline("embedded", run(header, prior));
  if (!remote) return null;
  if (reusable(remote.receipt)) yield* store.remember(header.key, remote.object);
  return immutable(remote);
});

type WorkRequest = {
  ctx: { project: C.Project; plan: C.ChecklistPlan; limits: Limits };
  view: C.View;
  use: Use;
  name: string;
};
export const embeddedWork = Effect.fnUntraced(function* ({ ctx, view, use, name }: WorkRequest) {
  const { claim, subjects } = use;
  const changes = name === "universal@1#policy-authority" ? ctx.plan.changes : [];
  const problem = use.problem ?? null;
  const { project, plan } = ctx;
  const { cell } = claim;
  const builtin = checks.get(name);
  if (!builtin) return yield* invalid("Missing implementation " + name);
  const { rule } = builtin;
  const baseline = yield* comparison({
    project,
    scope: plan.scope,
    cell,
    subjects,
    rule,
    paired: !!builtin.paired,
    local: builtin.local,
    mode: builtin.mode,
  });
  const inputs = fingerprint([
    "embedded/5",
    baseline.key,
    use.example ? [cell, [...use.example.files], [...use.example.gaps]] : null,
    problem,
    name,
    view.policy.digest,
    claim.requirement,
    claim.subjects,
    changes,
  ]);
  return {
    header: header(name, inputs, ctx.limits),
    native: false,
    available: true,
    validate: () => Effect.void,
    run: (subjects: readonly C.Subject[]) =>
      embedded({ view, builtin, subjects, changes, problem, baseline }),
  };
});

function replay({ check, proof }: { check: Inspection; proof: Inspection }) {
  for (const [reason, id] of proof.macroSites) check.macroSites.set(reason, id);
  const status = proof.disposition();
  for (const gap of proof.gaps) {
    if (status === "deterministic-limitation") check.limitation(gap);
    else if (status === "invalid") check.reject(gap);
    else check.gaps.add(gap);
  }
  for (const [diagnostic, keys] of proof.identities) check.identities.set(diagnostic, keys);
  for (const failure of proof.failures) check.failures.push(failure);
  return Effect.void;
}

const embedded = Effect.fn("tenet.tools.embedded")(function* ({
  view,
  builtin,
  subjects,
  changes,
  problem,
  baseline,
}: {
  view: C.View;
  builtin: RegressionCheck & { rule: C.Rule };
  subjects: readonly C.Subject[];
  changes: readonly C.PolicyChange[];
  problem: string | null;
  baseline: Comparison;
}) {
  const { rule, inspect: run, paired } = builtin;
  const evidence = yield* existingEvidence(view);
  const proof = evidence ? yield* evidence.observe(rule.clause) : undefined;
  const batch = ["file", "symbol", "package"].includes(rule.domain);
  const inspected = new Map<string, Inspection>();
  const inspect: Check = (check) => {
    if (check.ctx !== view) return run(check);
    if (proof) return replay({ check, proof });
    if (evidence && batch && !problem) inspected.set(check.item.id, check);
    return run(check);
  };
  const result = yield* regressions({
    view,
    subjects,
    rule,
    inspect,
    changes,
    comparison: baseline,
    paired,
  });
  if (result.gaps.length && inspected.size) evidence?.local.set(rule.clause, inspected);
  const outcome = finish({ result, problem });
  const { macroSites: known, ...receipt } = outcome;
  const sites = yield* identifySites(view, baseline.base, outcome.gaps, known);
  return sites.length ? { ...receipt, macroSites: sites } : receipt;
}, Effect.mapError(toolsError));
function finish({ result, problem }: { result: Evidence; problem: string | null }): Outcome {
  const gaps = problem ? [...new Set([...result.gaps, problem])] : result.gaps;
  const disposition = problem
    ? ("missing-prerequisite" as const)
    : (result.disposition ?? "invalid");
  return { ...result, gaps, disposition, exit: null, stdout: null, stderr: null };
}
