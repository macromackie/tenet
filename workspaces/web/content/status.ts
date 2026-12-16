import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function status({ scenes: { plan }, existing }: Walkthrough) {
  return `<p>Run <code>tenet</code> alone to see repository health, adopted standards and whether the latest check still describes your checkout.</p>
    <p>An out-of-date ceiling approval blocks both <code>status</code> and <code>check</code> with exit 3. Run <code>tenet sync --dry-run</code> to review the changed digest with the contract owner.</p>
    <h2>Plan a file</h2>
    <p>Ask about a path before creating it. Tenet resolves ownership without calling a model.</p>
    ${sample(plan.command, plan.output)}
    <p>Look for allowed imports, hazards, applicable clauses and expected edits. If Tenet can’t verify a current example, it says so.</p>
    <h2>After the edit</h2>
    ${sample(plan.command, existing)}
    <p>The path now exists. Use <code>--json</code> to inspect placement under <code>guide</code> and unmatched globs under <code>health</code>. A stale check still describes its original snapshot. <a href="/check">Run a new check</a> to review the edit.</p>`;
}
