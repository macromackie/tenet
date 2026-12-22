import { block } from "../src/render.ts";

export const contract = `---
id: mail.delivery
kind: boundary
owner: mailer
governs: ["src/providers/**"]
---
# Mail delivery

## Keep retries with the provider. {#retry}
The mail provider owns its retry logic.`;

export function contracts() {
  return `<p>Add rules in <code>.contracts/delivery/CONTRACT.md</code>.</p>${block(contract)}<p>Link parents with <code>Implements</code>; globs resolve beside <code>.contracts/</code>. Exclusions like <code>!**/*.test.ts</code> subtract from includes. Bind maps with <code>topology: dependencies.json</code>. Only matching test files can use test-only imports.</p><h2>Generated inputs</h2><p>Lockfiles default to generated. List ignored compiler inputs under <code>[roles]</code> and generate them first; lint and format skip them. Narrowing production coverage needs root approval of both role digests.</p>${block('[roles]\ngenerated = ["apps/web/src/routeTree.gen.ts"]')}<h2>Packs</h2><p>Upgrades preserve selections. Pick one version per family (available: <code>universal@1</code>–<code>3</code>, <code>typescript@1</code>–<code>2</code>, <code>python@1</code>, <code>rust@1</code>).</p>${block('[pack]\nuse = ["universal@3", "typescript@2"]')}<p>These 33 rules cover tests, automation, errors and ownership. Audit debt with <a href="/check">check --all</a>.</p><h2>Suffixes</h2><p>Under <code>[policy]</code>, allow <code>typescript@2</code> suffixes.</p>${block('filenameRoles = ["schemas", "constants", "errors", "types"]')}<p><code>mail-queue.types.ts</code> keeps its suffix; stems and folders stay kebab-case.</p><h2>Limits and hazards</h2><p>New files stay ≤300 lines and functions ≤50. To keep debt, bind the preview’s <code>from</code> digest to <code>ceiling_ratchet</code> in root <code>.contracts/decisions.yaml</code>; shrinking lowers the cap.</p><p>Isolate hazards in <code>unsafe/</code> with a <code>[[hazard]]</code> entry (ID, path, rule, owner, reason, removal). Nominate a safe <a href="/status">example</a>.</p>`;
}
