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
    <p>In Tenet’s repository, L0 sets engineering rules, L1 defines product guarantees and L2 assigns them to a workspace. A local clause can project a parent guarantee through an <code>Implements</code> link to its stable anchor.</p>
    <p>The glob sets scope relative to the directory containing <code>.contracts/</code>. A link explains intent. A check or semantic review supplies evidence. This prose clause needs a configured reviewer for full verification.</p>
    <h2>Set scope and roles</h2>
    <p>Combine positive globs, then subtract exclusions such as <code>!**/*.test.ts</code>. In <code>tenet.toml</code>, put explicit file globs under <code>[roles]</code>. Conflicting roles fail validation. Use <code>topology: dependencies.json</code> in contract front matter to bind a workspace package map.</p>
    <h2>Reduce existing size debt</h2>
    <p>Review the dry-run measurements before recording a root owner’s <code>ceiling_ratchet</code> in <code>.contracts/decisions.yaml</code>. A 72-line function that shrinks to 60 in Git can no longer grow to 61. New functions have a 50-line limit and new files have a 300-line limit.</p>
    <h2>Contain hazards</h2>
    <p>Keep exceptional operations in <code>unsafe/</code> behind one safe entry. Declare the path, rule, owner, reason and removal condition with a unique ID in <code>[[hazard]]</code>. Nominate a safe example for the <a href="/status">placement guide</a>.</p>`;
}
