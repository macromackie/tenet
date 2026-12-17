import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function status({ scenes: { plan }, existing }: Walkthrough) {
  return `<p>Bare <code>tenet</code> reports health, standards and check freshness. Stale ceiling approvals block status and check with exit 3. Review the sync preview with the owner.</p>
    <h2>Plan a file offline</h2>
    ${sample(plan.command, plan.output)}
    <p>Start with <code>guide.localContracts</code>, then review broader defaults, imports, hazards and verified examples. Adopted rules outrank local habits. Preserve required SDK callbacks.</p>
    <h2>Review scope</h2>
    <p><code>health.pressure</code> ranks contracts and overlapping scopes by document words × production files. Matching files can have distinct obligations. Compare <code>guide.policyWeight</code> for one path. Check <code>scopePreview</code> in <code>tenet sync --dry-run --json</code> after edits.</p>
    <h2>After the edit</h2>
    ${sample(plan.command, existing)}
    <p>Inspect placement in the JSON guide and unmatched globs in health. <a href="/check">Recheck</a> stale results.</p>`;
}
