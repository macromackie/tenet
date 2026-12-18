import { block } from "../src/render.ts";

export function architecture() {
  return `<p>Tenet saves the Git comparison, files and rules used for each review. Each module imports only earlier ones in this order.</p>
    ${block(`snapshot → graph → contracts
         → sandbox → tools → check
         → review → storage → cli`)}
    <h2>One checklist</h2>
    <p>Coordinator and workers run compilers and linters on the same saved files, each in its own temporary directory. Text, JSON and Actions show identical results.</p>
    <p>Checks reuse BLAKE3-verified syntax and graph summaries. If a tool could not resolve an import, reusing that result keeps the check inconclusive.</p>
    <h2>Suggested improvements</h2>
    <p>Audits highlight up to five changes. For circular imports (runtime only, not type-only edges), check the proposed dependency to remove against callers. The <a href="/check">rubric</a> scores maintainability separately.</p>
    <h2>After a move</h2>
    <p>Moving the <a href="/quickstart">helper</a> changes imports. Tenet compares your edit with both the last check and the Git base. New callers can trigger a recheck of earlier passes. Keep <code>.tenet/v2/</code> private; deleting it removes history and cached results.</p>`;
}
