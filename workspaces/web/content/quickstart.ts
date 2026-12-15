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
  const [status, fail, ask, plan, pass] = walk.scenes;
  return `<p>Build the standalone binary, then try one change in an empty directory. You’ll introduce a misplaced helper and fix it yourself.</p>
    <h2>Build from the repository root</h2>
    ${block("mise install\nmise exec -- bun install --frozen-lockfile\nmise run build\n./workspaces/core/bin/tenet --version")}
    <p>Copy <code>workspaces/core/bin/tenet</code> onto your PATH. Switch to an empty directory outside this checkout.</p>
    <h2>Adopt the universal pack</h2>
    ${sample(command(examples.preview), walk.preview)}
    ${sample(command(examples.adopt), walk.adopt)}
    <p>Only the second command writes <code>tenet.toml</code>. Starting before you add source files keeps this exercise independent of native tools and model credentials.</p>
    <h2>Plan the provider</h2>
    <p>Create <code>package.json</code> with this content.</p>${block(manifest)}
    ${sample(status.command, status.output)}
    <h2>Introduce a misplaced helper</h2>
    <p>Create <code>src/providers/mail.ts</code> with an import from the shared directory.</p>
    ${block(provider)}
    <p>Put the helper in <code>src/shared/retry.ts</code>.</p>${block(retry)}
    ${sample(fail.command, fail.output)}
    <p>The check exits with 1. Set the shell variable <code>finding</code> to the run and finding ID printed by the check, such as <code>R42/F1</code>.</p>
    ${sample(ask.command, ask.output)}
    ${sample(plan.command, plan.output)}
    <h2>Make the edit</h2>
    <p>Move <code>retry.ts</code> into <code>src/providers/</code>. Update <code>mail.ts</code> to import its neighbor.</p>
    ${block(corrected)}${sample(pass.command, pass.output)}
    <p>The check now exits with 0. These excerpts omit run identifiers and evidence hashes.</p>
    <h2>Adopt language checks separately</h2>
    <p>Try <code>${command(examples.preview)}</code> again. The new files bring in <code>typescript@1</code>. Review conflicts, configure strict TypeScript and install Oxlint, Oxfmt and TypeScript before syncing again. Commit the configuration with your <a href="/contracts">contracts</a>.</p>`;
}
