import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function ask({ scenes: { inspect }, followUp }: Walkthrough) {
  return `<p>Use the run or finding ID from your check. The recorded evidence remains available after you edit the file.</p>
    ${sample(inspect.command, inspect.output)}
    <p>The citation points to the original helper. The rule requires placing it with its owner. Moving it next to the provider is one way to meet that requirement.</p>
    <p>For an audit, look up its run ID with <code>--json</code>. The <code>rubric</code> shows each judge’s evidence references or why a decision is missing.</p>
    <p>For the latest recorded assessment of a contract or clause, use its ID, such as <code>mail.delivery#retry</code>. In JSON, <code>verdict</code> belongs to the check. A successful lookup returns <code>exit</code> 0 even when the check failed.</p>
    <h2>Ask a follow-up</h2>
    ${sample(followUp.command, followUp.output)}
    <p>This zero-budget walkthrough example exits with 2. The record is still available. In normal use, <code>check</code> and <code>ask</code> require <code>OPENROUTER_API_KEY</code> and fail fast without it.</p>
    <p>Answers cite saved observations. A question cannot change the verdict or rerun tools. Only a <a href="/check">new check</a> can verify your edit.</p>`;
}
