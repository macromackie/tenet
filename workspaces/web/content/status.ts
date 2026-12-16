import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function status({ scenes: { plan }, existing }: Walkthrough) {
  return `<p>Bare <code>tenet</code> reports health, standards and check freshness. Stale ceiling approvals block status and check with exit 3. Review the sync preview with the owner.</p>
    <h2>Plan a file offline</h2>
    ${sample(plan.command, plan.output)}
    <p>Check ownership, imports, hazards and verified examples. Follow adopted policy over local habits. Under <code>typescript@2</code>, prefer named inputs for a new operation even if nearby helpers take positional arguments. Preserve callback signatures required by an SDK.</p>
    <h2>Review scope</h2>
    <p>Inspect <code>health.pressure</code> for identical scopes, stale bindings and median, p95 and maximum clauses per file. After policy edits, check <code>scopePreview</code> in <code>tenet sync --dry-run --json</code> for coverage changes across workspaces.</p>
    <h2>After the edit</h2>
    ${sample(plan.command, existing)}
    <p>Inspect placement in the JSON guide and unmatched globs in health. <a href="/check">Recheck</a> stale results.</p>`;
}
