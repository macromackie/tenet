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
  return `<p>Start with Git and an empty directory. Load <code>OPENROUTER_API_KEY</code> before your first review.</p>
<h2>Install</h2>${block("mise use -g github:macromackie/tenet")}
<p>Linux requires glibc. Keep local review history out of Git.</p>
${block("git init -b main\necho '.tenet/' > .gitignore")}
<h2>Adopt rules</h2>${sample(command(examples.preview), walk.preview)}
<p>Only <code>sync</code> writes <code>tenet.toml</code>.</p>
${sample(command(examples.adopt), walk.adopt)}
<p>Commit the baseline.</p>
${block(`echo '${manifest}' > package.json
git add .gitignore package.json tenet.toml
git commit -m "Adopt"
mkdir -p src/providers src/shared`)}
${sample(plan.command, plan.output)}
<h2>Trigger a finding</h2><p>Create <code>src/providers/mail.ts</code>.</p>
${block(provider)}
<p>Put its helper in <code>src/shared/retry.ts</code>.</p>
${block(retry)}
${sample(failure.command, failure.output)}
<p>The check exits 1. Inspect <code>R1/F1</code> (run 1, finding 1).</p>
${sample(inspect.command, inspect.output)}
<h2>Fix the import</h2><p>Move retry.ts beside mail.ts and update the import.</p>
${block(corrected)}
${sample(fix.command, fix.output)}
<p>The <a href="/check">recheck</a> passes with exit 0.</p>
<h2>TypeScript</h2><p>Preview packs with <code>tenet sync --dry-run</code>, add <code>tsconfig.json</code> and install missing tools, then run <code>tenet sync</code>. See <a href="/contracts">packs</a>.</p>`;
}
