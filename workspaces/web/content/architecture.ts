import { block } from "../src/render.ts";

export function architecture() {
  return `<p>Tenet freezes the Git comparison and the working tree. The checklist ties each finding to the code and policy the reviewer saw.</p>
    <p>The CLI connects nine modules. Each can import only its declared dependencies earlier in this order.</p>
    ${block(`snapshot → graph → contracts
         → sandbox → tools → check
         → review → storage → cli`)}
    <h2>One checklist</h2>
    <p>Native tools and the review coordinator can work at the same time. When several claims need the same compiler result, Tenet runs the compiler once. A diagnostic can appear while a reviewer is still tracing a caller.</p>
    <p>The terminal follows committed checklist updates. Each row counts once, even when several workers contribute evidence. The final text, JSON and Actions summary come from the same report.</p>
    <h2>What changes after a move?</h2>
    <p>Moving the <a href="/quickstart">retry helper</a> changes directory membership and an import. Tenet checks what changed since the last run as well as the Git comparison. A new caller can reopen a row even if the provider stayed the same.</p>
    <p>Keep <code>.tenet/v2/</code> private and out of Git. Deleting it removes saved evidence, follow-ups and reuse. You can still start a new check.</p>`;
}
