import { block } from "../src/render.ts";

export function architecture() {
  return `<p>Tenet freezes the Git comparison, code and policy. Each module imports only declared dependencies earlier in this order.</p>
    ${block(`snapshot → graph → contracts
         → sandbox → tools → check
         → review → storage → cli`)}
    <h2>One checklist</h2>
    <p>Coordinator and subagents invoke deterministic probes as tools during live review. Compilers share sealed inputs with isolated scratch space. Text, JSON and Actions show identical results.</p>
    <p>Checks reuse BLAKE3-verified syntax and graph summaries. Reusing a deterministic limitation preserves its gap.</p>
    <h2>Architectural campaigns</h2>
    <p>Audits highlight up to five campaigns. Trace a runtime cycle through its imports. Type-only edges do not count. Check the proposed cut against callers and counterevidence. The <a href="/check">rubric</a> scores maintenance separately.</p>
    <h2>After a move</h2>
    <p>Moving the <a href="/quickstart">helper</a> changes imports. Tenet compares your edit with the last check as well as the Git base. New callers can reopen prior passes. Keep <code>.tenet/v2/</code> private. Deleting it loses evidence, follow-ups and reuse.</p>`;
}
