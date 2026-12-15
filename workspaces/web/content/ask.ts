import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function ask({ scenes: [, , step] }: Walkthrough) {
  return `<p>Set <code>finding</code> to the reference printed by the failed check. It names both the saved run and the finding.</p>
    ${sample(step.command, step.output)}
    <p>The answer cites the original snapshot, clause and evidence. The requirement comes from the recorded policy. Suggested fixes are advice.</p>
    <h2>Consider an alternative</h2>
    ${block(command(examples.alternative))}
    <p>Here the provider owns the helper. Moving it next to the provider makes that ownership visible. The original report and session stay unchanged. Only a <a href="/check">fresh check</a> verifies the edit.</p>`;
}
