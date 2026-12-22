import { block } from "../src/render.ts";

export function architecture() {
  return `<p>Tenet saves the files, rules and Git comparison for each check. The coordinator and workers see the same snapshot.</p>
${block(`snapshot → graph → contracts
         → sandbox → tools → check
         → review → storage → cli`)}
<h2>Parallel review</h2>
<p>Compilers and linters start alongside the coordinator. Workers share their results and can read up to eight file or diff excerpts at once. Larger assignments start first. A second worker must independently confirm the cause and location of a behavioral failure.</p>
<h2>After an edit</h2>
<p>Tenet computes the diff once and reuses verified summaries of unchanged files. It follows imports through re-exports and constant file URLs. A new caller can reopen a passing row. One writer records the evidence for <a href="/ask">later questions</a>. Keep <code>.tenet/v2/</code> private. Deleting it clears history and cache.</p>`;
}
