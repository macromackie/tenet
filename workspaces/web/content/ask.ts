import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function ask({ scenes: { inspect }, followUp }: Walkthrough) {
  return `<p>Look up a run, finding, contract or clause. Tenet reads the original evidence even after you edit the code.</p>
${sample(inspect.command, inspect.output)}
<p>In JSON, <code>exit</code> reports whether the lookup succeeded. Here it is 0 even though the original <code>verdict</code> was 1.</p>
<h2>Ask a question</h2>
${sample(followUp.command, followUp.output)}
<p>A question requests a live answer. Both forms require <code>OPENROUTER_API_KEY</code>. To challenge the verdict, use <a href="/check">check</a>.</p>`;
}
