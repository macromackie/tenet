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
  return `<p>Save this rule in <code>.contracts/delivery/CONTRACT.md</code>.</p>
${block(contract)}
<p>Resolve paths from the directory containing <code>.contracts/</code>. Exclusions like <code>!**/*.test.ts</code> remove matches. Link parent rules with <code>Implements</code>. Use <code>topology: dependencies.json</code> for a dependency map.</p>
<h2>Generated inputs</h2>
<p>Tenet treats lockfiles as generated. List ignored JavaScript or TypeScript inputs by exact path in <code>tenet.toml</code>. Generate them before review. Compilers can read them while lint and format checks skip them.</p>
${block('[roles]\ngenerated = ["apps/web/src/routeTree.gen.ts"]')}
<p>Removing production coverage requires the root owner’s approval of both role digests.</p>
<h2>Packs</h2>
<p>Upgrades preserve selections. Pick one version per family from universal (1–3), typescript (1–2), python (1) and rust (1).</p>
${block('[pack]\nuse = ["universal@3", "typescript@2"]')}
<p>These 33 rules include <code>verification-parity</code>, which follows shell branches, CI matrix choices and mise task selectors to compare the checks that actually run.</p>
<h2>Filenames</h2>
<p>With <code>typescript@2</code>, allow suffixes like <code>mail-queue.types.ts</code> while keeping the stem in kebab-case.</p>
${block('[policy]\nfilenameRoles = ["schemas", "constants", "errors", "types"]')}
<h2>Limits and hazards</h2>
<p>New production files have a 300-line limit. Functions and methods have 50. An approved <code>ceiling_ratchet</code> in the root <code>.contracts/decisions.yaml</code> lets existing code shrink without growing back.</p>
<p>Isolate hazards in <code>unsafe/</code> and declare them under <code>[[hazard]]</code>. Checks follow raw SQL calls through typed SQLite callbacks. Nominate a safe <a href="/status">example</a>.</p>`;
}
