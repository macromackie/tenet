import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: [, fail, , preview, pass] }: Walkthrough) {
  return `<p>Verify the changed subjects. Each finding connects a location to a clause and explains the impact.</p>
    ${sample(fail.command, fail.output)}
    <p>The shared directory hides who owns the retry logic. Use the printed reference to <a href="/ask">ask about the finding</a>.</p>
    <h2>Preview the correction</h2>
    ${sample(preview.command, preview.output)}
    <p>The preview orders steps by dependency and saves no run. Move the helper beside the provider, update its import and check again.</p>
    ${sample(pass.command, pass.output)}
    <p>Passed, violated and unverified obligations make up the request. Exclusions sit outside it. Reused results already count toward their outcomes. A missing tool can leave a gap even when no violation appears.</p>
    <h2>Read a mechanical report</h2>
    <p>Tenet 1.2 writes one <code>tenet.check/2</code> document for a JSON check. Read <code>causes</code> for shared gaps and <code>advisories</code> for scope issues and adopted debt. Use <code>--include-excluded</code> to inspect individual excluded subjects. Progress goes to stderr. An invalid request returns <code>tenet.error/1</code> and exit 3.</p>
    <p>During migration, add <code>--head-only</code> to a repository-wide mechanical check to assess the working tree. The missing comparison remains unverified. Use <code>--trace</code> for detailed local spans.</p>`;
}
