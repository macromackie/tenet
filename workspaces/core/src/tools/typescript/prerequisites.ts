import { Effect } from "effect";
import { lstatSync } from "node:fs";
import { posix } from "node:path";
import type { Project } from "../../contracts/index.ts";
import { packageOwner } from "../../graph/index.ts";
import type { Prepared } from "../../sandbox/index.ts";
import type { Diagnostic, Outcome } from "../receipt.ts";
import { packageName } from "./tsc.ts";

type Missing = { diagnostic: Diagnostic; from: string; specifier: string };

function unresolved(diagnostics: readonly Diagnostic[]) {
  const missing: Missing[] = [];
  for (const diagnostic of diagnostics) {
    if (diagnostic.code !== "TS2307" || !diagnostic.location) continue;
    const specifier = /^Cannot find module '([^']+)'(?: |\.|$)/u.exec(diagnostic.observed)?.[1];
    if (specifier) missing.push({ diagnostic, from: diagnostic.location.path, specifier });
  }
  return missing;
}

const generated = Effect.fnUntraced(function* (
  { graph, snapshot }: Project["head"],
  missing: Missing[],
  reasons: Map<Diagnostic, string>,
) {
  if (!snapshot.manifest.members.some((m) => m.lane === "generated" && !m.entry)) return;
  for (const [from, imports] of Map.groupBy(missing, (item) => item.from)) {
    const edges = yield* graph.imports(from).pipe(Effect.orElseSucceed(() => null));
    for (const { diagnostic, specifier } of imports) {
      const issue = edges?.value.find((edge) => edge.specifier === specifier)?.issue;
      if (issue?.origin !== "declared_generated" || !issue.input) continue;
      reasons.set(
        diagnostic,
        `Missing generated input ${issue.input} (tenet.toml). Run the repository build or generator before checking again.`,
      );
    }
  }
});

function missingLink(dir: string, name: string) {
  let path = posix.join(dir, "node_modules");
  for (const segment of name.split("/")) {
    const parent = lstatSync(path, { throwIfNoEntry: false });
    if (!parent) return true;
    if (!parent.isDirectory()) return false;
    path = posix.join(path, segment);
  }
  return !lstatSync(path, { throwIfNoEntry: false });
}

// An unresolved export from a linked or hoisted package is not evidence
// of a missing installation. Never follow package links out of the checkout.
function absent(root: string, from: string, name: string) {
  return Effect.try(() => {
    let dir = root;
    for (const part of [".", ...from.split("/").slice(0, -1)]) {
      dir = posix.join(dir, part);
      if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
      if (!missingLink(dir, name)) return false;
    }
    return true;
  }).pipe(Effect.orElseSucceed(() => false));
}

const dependencies = Effect.fnUntraced(function* ({ head, revision }: Project, missing: Missing[]) {
  const reasons = new Map<Diagnostic, string>();
  if (!missing.length) return reasons;
  const packages = yield* head.graph.packages(".").pipe(Effect.orElseSucceed(() => null));
  if (!packages) return reasons;
  const checked = new Map<string, boolean>();
  for (const { diagnostic, from, specifier } of missing) {
    const name = packageName(specifier);
    if (!name) continue;
    const owner = packageOwner(packages.value, from);
    if (!owner?.dependencies.includes(name) || owner.id === name) continue;
    const key = posix.join(posix.dirname(from), "node_modules", name);
    if (!checked.has(key)) checked.set(key, yield* absent(revision.root, from, name));
    if (checked.get(key))
      reasons.set(
        diagnostic,
        `Missing node_modules/${name} declared in ${owner.manifest}. Run repository setup to install workspace dependencies.`,
      );
  }
  return reasons;
});

export const prerequisites = Effect.fnUntraced(function* (
  project: Project,
  prepared: Prepared,
  outcome: Outcome,
): Effect.fn.Return<Outcome> {
  const missing = unresolved(outcome.diagnostics);
  if (!missing.length) return outcome;
  const reasons = new Map<Diagnostic, string>();
  yield* generated(project.head, missing, reasons);
  const packages = yield* dependencies(
    project,
    missing.filter((m) => !reasons.has(m.diagnostic)),
  );
  const gaps = new Set(outcome.gaps);
  if (packages.size) {
    const valid = yield* Effect.isSuccess(prepared.validate());
    if (!valid) gaps.add("Cannot verify the installation used by tsc. Rerun after setup.");
    else for (const [diagnostic, reason] of packages) reasons.set(diagnostic, reason);
  }
  if (!reasons.size && gaps.size === outcome.gaps.length) return outcome;
  for (const reason of reasons.values()) gaps.add(reason);
  return {
    ...outcome,
    disposition: outcome.gaps.length ? (outcome.disposition ?? "invalid") : "missing-prerequisite",
    covered: [],
    gaps: [...gaps],
    diagnostics: outcome.diagnostics.map((d) => ({ ...d, guidance: reasons.get(d) ?? d.guidance })),
  };
});
