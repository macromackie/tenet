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
  return `<p>Find a misplaced retry helper and fix it yourself. This example needs Git and the standalone binary. It runs offline.</p>
    <h2>Build from the repository root</h2>
    ${block("mise install\nmise exec -- bun install --frozen-lockfile\nmise run build\n./workspaces/core/bin/tenet --version")}
    <p>Put <code>workspaces/core/bin/tenet</code> on your PATH. Start in an empty directory outside this checkout. Keep local history private.</p>
    ${block("git init -b main\necho '.tenet/' > .gitignore")}
    <h2>Adopt the universal rules</h2>
    ${sample(command(examples.preview), walk.preview)}
    <p>Read the proposed configuration and check for conflicts. Only the next command writes <code>tenet.toml</code>.</p>
    ${sample(command(examples.adopt), walk.adopt)}
    <p>Give the package a name and commit the baseline for the comparison with HEAD.</p>
    ${block(`echo '${manifest}' > package.json
git add .gitignore package.json tenet.toml
git commit -m "Adopt"
mkdir -p src/providers src/shared`)}
    ${sample(plan.command, plan.output)}
    <h2>Introduce a misplaced helper</h2>
    <p>Create <code>src/providers/mail.ts</code>.</p>${block(provider)}
    <p>Put its helper in <code>src/shared/retry.ts</code>.</p>${block(retry)}
    ${sample(failure.command, failure.output)}
    <p>The check exits with 1. Use the finding ID from your output to see the rule and the source line.</p>
    ${sample(inspect.command, inspect.output)}
    <h2>Fix the import</h2>
    <p>Move <code>retry.ts</code> into <code>src/providers/</code>. Change <code>mail.ts</code> to import its neighbor.</p>
    ${block(corrected)}${sample(fix.command, fix.output)}
    <p>The recheck exits with 0. Run it again to see <a href="/check">which results Tenet can reuse</a>.</p>
    <h2>Add TypeScript checks</h2>
    <p>Try <code>${command(examples.preview)}</code> again. The preview now proposes <code>typescript@1</code> and reports a missing <code>tsconfig.json</code>. Enable strict mode and <code>noUncheckedIndexedAccess</code>. Install TypeScript, Oxlint and Oxfmt before adopting the additional rules.</p>`;
}
