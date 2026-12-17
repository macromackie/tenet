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
  return `<p>Add a semantic rule in <code>.contracts/delivery/CONTRACT.md</code>.</p>
    ${block(contract)}
    <p>Link parent guarantees with <code>Implements</code>. Globs start beside <code>.contracts/</code>. Exclusions like <code>!**/*.test.ts</code> subtract from all includes. Bind package maps with <code>topology: dependencies.json</code>. In mixed npm/Cargo maps, identify packages by manifest. Only matching test sources can use test-only imports.</p>
    <h2>Generated inputs</h2>
    <p>Lockfiles default to generated. List ignored compiler inputs in tenet.toml and generate them before checking. Lint and format skip them. Narrowing production coverage requires root approval of both role digests.</p>
    ${block('[roles]\ngenerated = ["apps/web/src/routeTree.gen.ts"]')}
    <h2>Adopt rules</h2>
    <p>Upgrades preserve selections. Choose one version per family.</p>
    ${block('[pack]\nuse = ["universal@3", "typescript@2"]')}
    <p>These 33 rules cover test integrity, automation, stable error handling and ownership. Audit inherited debt with <a href="/check">check --all</a>.</p>
    <h2>Filename suffixes</h2>
    <p>For <code>typescript@2</code>, select suffixes under <code>[policy]</code>.</p>
    ${block('filenameRoles = ["schemas", "constants", "errors", "types"]')}
    <p><code>mail-queue.types.ts</code> keeps its suffix. Stems and folders still use kebab-case. Production checks still apply.</p>
    <h2>Limits and hazards</h2>
    <p>Bind the sync preview’s <code>from</code> digest to <code>ceiling_ratchet</code> in the root <code>.contracts/decisions.yaml</code>. Only the owning workspace inherits debt. Shrinking a function to 60 lines caps it there. Limit new files to 300 lines and functions to 50.</p>
    <p>Isolate hazards behind one safe entry in <code>unsafe/</code>. Give each <code>[[hazard]]</code> a unique ID, path, rule, owner, reason and removal condition. Nominate a safe <a href="/status">example</a>.</p>`;
}
