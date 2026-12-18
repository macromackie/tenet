import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function ask({ scenes: { inspect }, followUp }: Walkthrough) {
  return `<p>Use a run or finding ID to inspect the original evidence, even after edits.</p>
    ${sample(inspect.command, inspect.output)}
    <p>Use a contract or clause ID like <code>mail.delivery#retry</code> for its latest review.</p>
    <p>With <code>--json</code>, <code>exit</code> is 0 when the lookup works, even if the original <code>verdict</code> failed. An audit’s <code>rubric</code> shows one worker’s evidence per sampled item.</p>
    <h2>Ask a follow-up</h2>
    ${sample(followUp.command, followUp.output)}
    <p><code>ask</code> requires <code>OPENROUTER_API_KEY</code> and positive limits (exit 3 otherwise).</p>
    <p>Answers cite the original review. <code>ask</code> cannot rerun tools or change results; verify fixes with a <a href="/check">new check</a>.</p>`;
}
