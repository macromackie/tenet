import { block } from "../src/render.ts";

export function architecture() {
  return `<p>Each check saves the Git diff, files and rules. Modules import only earlier layers:</p>${block(`snapshot → graph → contracts
         → sandbox → tools → check
         → review → storage → cli`)}<h2>One checklist</h2><p>Coordinator and workers run compilers and linters on identical saved files in temp dirs. Text, JSON and Actions match. BLAKE3-verified syntax and graph summaries speed reruns; unresolved import gaps stay inconclusive.</p><h2>Suggestions</h2><p>Audits list up to five fixes. For runtime import cycles (not type-only), verify the suggested edge against callers. <a href="/check">Scores</a> stay advisory.</p><h2>After a move</h2><p>Moving the <a href="/quickstart">helper</a> updates imports. Tenet compares edits with the last run and Git base; new callers can reopen passes. Keep <code>.tenet/v2/</code> private; deleting it clears history and cache.</p>`;
}
