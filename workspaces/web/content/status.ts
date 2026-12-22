import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function status({ scenes: { plan }, existing }: Walkthrough) {
  return `<p>Bare <code>tenet</code> shows health, packs and freshness. Stale ceiling approvals exit 3. Neither <code>status</code> nor <code>sync</code> runs checks.</p><h2>Plan a file</h2>${sample(plan.command, plan.output)}<p>Check <code>guide.localContracts</code>, imports, hazards and verified examples. Adopted rules beat local habits; keep required SDK callbacks.</p><h2>Scope</h2><p><code>health.pressure</code> ranks overlaps by words × prod files (<code>guide.policyWeight</code> per path). Check <code>scopePreview</code> in <code>tenet sync --dry-run --json</code> after edits.</p><h2>After editing</h2>${sample(plan.command, existing)}<p>Verify placement and globs. <a href="/check">Recheck</a> stale runs.</p>`;
}
