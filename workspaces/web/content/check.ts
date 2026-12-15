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
    <p>Passed, violated and unverified obligations make up the request. Exclusions sit outside it. Reused results already count toward their outcomes. A missing tool can leave a gap even when no violation appears.</p>`;
}
