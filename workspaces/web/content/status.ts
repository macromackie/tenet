import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function status({ scenes: { plan }, existing }: Walkthrough) {
  return `<p>Bare <code>tenet</code> shows repository health, adopted rules and whether the last check is current. Stale size approvals cause exit 3.</p>
<h2>Before creating a file</h2>
${sample(plan.command, plan.output)}
<p>Check the owner, allowed imports, hazards and verified examples. Follow adopted rules even when nearby code differs.</p>
<h2>After editing</h2>
${sample(plan.command, existing)}
<p>With <code>--json</code>, compare <code>guide.policyWeight.words</code> for whole contracts with <code>applicableClauseWords</code> for just the clauses governing this file. Preview changes in <code>scopePreview</code> with <code>tenet sync --dry-run --json</code>.</p>`;
}
