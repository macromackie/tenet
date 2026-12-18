import { block, sample } from "../src/render.ts";
import {
  command,
  examples,
  manifest,
  provider,
  retry,
  corrected,
  type Walkthrough,
} from "../src/walkthrough/index.ts";

export function quickstart(walk: Walkthrough) {
  const { plan, failure, inspect, fix } = walk.scenes;
  return `<p>Find and fix a misplaced helper. You need Git, Tenet and an OpenRouter key (<code>OPENROUTER_API_KEY</code>; <code>check</code> and <code>ask</code> require live LLMs).</p>
    <h2>Build from the repository root</h2>
    ${block("mise install\nmise exec -- bun install --frozen-lockfile\nmise run build\n./workspaces/core/bin/tenet --version")}
    <p>Add <code>workspaces/core/bin</code> to PATH. Start in an empty directory elsewhere.</p>
    ${block("git init -b main\necho '.tenet/' > .gitignore")}
    <h2>Adopt the universal rules</h2>
    ${sample(command(examples.preview), walk.preview)}
    <p>Check for conflicts. Only sync writes <code>tenet.toml</code>.</p>
    ${sample(command(examples.adopt), walk.adopt)}
    <p>Commit the baseline.</p>
    ${block(`echo '${manifest}' > package.json
git add .gitignore package.json tenet.toml
git commit -m "Adopt"
mkdir -p src/providers src/shared`)}
    ${sample(plan.command, plan.output)}
    <h2>Introduce a misplaced helper</h2>
    <p>Create <code>src/providers/mail.ts</code>.</p>${block(provider)}
    <p>Put its helper in <code>src/shared/retry.ts</code> and set <code>OPENROUTER_API_KEY</code>.</p>${block(retry)}
    ${sample(failure.command, failure.output)}
    <p>Exit 1 confirms a failure. Ask about your finding ID (for example <code>R1/F1</code> means run 1, finding 1).</p>
    ${sample(inspect.command, inspect.output)}
    <h2>Fix the import</h2>
    <p>Move retry.ts beside mail.ts and update the import.</p>
    ${block(corrected)}${sample(fix.command, fix.output)}
    <p>Exit 0 confirms the fix. <a href="/check">Recheck for reuse</a>.</p>
    <h2>Add TypeScript checks</h2>
    <p>Preview <code>typescript@1</code> with <code>${command(examples.preview)}</code>, install any missing tools (strict <code>tsconfig.json</code>, TypeScript, Oxlint, Oxfmt), then run <code>tenet sync</code>. See <a href="/contracts">rule packs</a>.</p>`;
}
