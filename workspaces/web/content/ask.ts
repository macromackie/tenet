import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function ask({ scenes: { inspect }, followUp }: Walkthrough) {
  return `<p>Inspect a run, finding, contract or clause from its original snapshot, even after edits.</p>${sample(inspect.command, inspect.output)}<p>Try <code>mail.delivery#retry</code> for its latest review. With <code>--json</code>, <code>exit</code> is 0 when found, even if the original <code>verdict</code> failed. Audits add <code>rubric</code> evidence.</p><h2>Follow-up</h2>${sample(followUp.command, followUp.output)}<p>Requires <code>OPENROUTER_API_KEY</code> and positive limits (exit 3 otherwise). <code>ask</code> is strictly read-only Q&amp;A: it cites recorded evidence and never reruns tools or changes verdicts. To push back or recheck, reply via <a href="/check">check</a>.</p>`;
}
