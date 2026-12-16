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
  return `<p>A contract records what the next edit must preserve. For example, add this local rule in <code>.contracts/delivery/CONTRACT.md</code> after the walkthrough.</p>
    ${block(contract)}
    <h2>Where authority comes from</h2>
    <p>Globs start beside <code>.contracts/</code>. A clause projects a parent guarantee with an <code>Implements</code> link. This prose clause needs semantic review.</p>
    <h2>Set scope and roles</h2>
    <p>Combine positive globs, then subtract exclusions like <code>!**/*.test.ts</code>. Bind a package map with <code>topology: dependencies.json</code>. Lockfiles default to generated. Narrowing production coverage via <code>[roles]</code> needs a root owner’s approval bound to both role digests.</p>
    <p>To include an ignored TypeScript input, add its literal path to the existing roles table in <code>tenet.toml</code>.</p>
    ${block('[roles]\ngenerated = ["apps/web/src/routeTree.gen.ts"]')}
    <p>Generate it before checking. The compiler and resolver see the file. Ordinary lint and format checks skip it.</p>
    <h2>Reduce size debt</h2>
    <p>Use the sync preview’s <code>from</code> digest for a <code>ceiling_ratchet</code> in the root <code>.contracts/decisions.yaml</code>. Only the authority clause’s workspace inherits debt. A function reduced from 72 to 60 lines in Git cannot grow to 61. New files and functions keep the 300 and 50 line limits.</p>
    <h2>Contain hazards</h2>
    <p>Keep exceptional operations in <code>unsafe/</code> behind one safe entry. Declare the path, rule, owner, reason and removal condition with a unique ID in <code>[[hazard]]</code>. Nominate a safe example for the <a href="/status">placement guide</a>.</p>`;
}
