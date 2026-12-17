import { Effect } from "effect";
import { applies, pathsFor } from "../../contracts/index.ts";
import type { Span, TypeScriptFacts } from "../../graph/index.ts";
import type { Inspection, RegressionCheck } from "../inspection.ts";

const typed = "typescript@2#typed-failures";
type Dispatch = TypeScriptFacts["failureDispatches"][number];

function position({ path, line, column }: Span) {
  return `${path}:${line}:${column}`;
}

function report(check: Inspection, site: Dispatch) {
  const route = site.provenance.map((step) => `${step.label} (${position(step)})`);
  check.fail(
    site,
    "Failure text controls a decision through " + route.join(" → ") + ".",
    "Changing diagnostic wording can change the selected behavior.",
    site.identity,
  );
}

function collect(
  facts: TypeScriptFacts,
  covered: boolean,
  direct: Set<string>,
  sites: Map<string, Dispatch>,
) {
  if (covered && applies(typed, facts.path))
    for (const test of facts.failureTests) direct.add(position(test));
  for (const site of facts.failureDispatches) sites.getOrInsert(position(site), site);
}

const inspect = Effect.fn("tenet.tools.stableFailureDispatch")(function* (check: Inspection) {
  const { graph, policy, snapshot } = check.ctx;
  const paths = snapshot.glob("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}");
  const subjects = yield* pathsFor(check.ctx, policy, paths);
  const covered = policy.packs.some((pack) => pack.rules.some((rule) => rule.clause === typed));
  const direct = new Set<string>();
  const sites = new Map<string, Dispatch>();
  for (const { target, role, gap } of subjects) {
    if (gap) check.gaps.add(gap);
    if (role !== "production") continue;
    const facts = check.resolved(yield* graph.typescriptFacts(target));
    if (!facts) continue;
    for (const gap of facts.failureGaps) check.limitation(gap);
    collect(facts, covered, direct, sites);
  }
  for (const [key, site] of sites) if (!direct.has(key)) report(check, site);
});

export const stableFailureDispatch: RegressionCheck = { inspect };
