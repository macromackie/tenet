import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function ask({ scenes: { inspect }, followUp }: Walkthrough) {
  return `<p>Use a run or finding ID to see the original evidence, even after edits.</p>
    ${sample(inspect.command, inspect.output)}
    <p>For the latest assessment, use a contract or clause ID like <code>mail.delivery#retry</code>.</p>
    <p>With <code>--json</code>, a successful lookup returns <code>exit</code> 0 even for a failed <code>verdict</code>. An audit’s <code>rubric</code> shows one worker’s evidence or gap per sampled criterion.</p>
    <h2>Ask a follow-up</h2>
    ${sample(followUp.command, followUp.output)}
    <p><code>ask</code> requires <code>OPENROUTER_API_KEY</code> and positive limits (exit 3 otherwise).</p>
    <p>The coordinator cites saved observations. It cannot rerun probes or change the verdict. Verify edits with a <a href="/check">new check</a>.</p>`;
}
