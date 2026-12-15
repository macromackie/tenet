import { sample } from "../src/render.ts";
import type { Walkthrough } from "../src/walkthrough/index.ts";

export function status({ scenes: [first], existing }: Walkthrough) {
  return `<p>Check ownership before creating a file.</p>
  ${sample(first.command, first.output)}
  <h2>After you add the file</h2>
  ${sample(first.command, existing)}
  <p>The guide shows allowed imports, hazards and verified examples. Repository freshness tracks checks on disk. Virtual checks appear separately as <code>last_overlay_run</code>.</p>
  <h2>Check adoption</h2>
  <p>Use <code>status --strict</code> to catch missing contracts, legacy policy or empty scopes. Inspect unmatched globs and unsupported language roots in the repository health report. For a saved run, <code>--no-replay-exit</code> returns zero on successful retrieval while preserving the recorded verdict.</p>
  <p>Run <code>tenet</code> alone for repository status, then <a href="/check">check the change</a>.</p>`;
}
