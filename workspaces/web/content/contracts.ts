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
    <h2>Contain hazards</h2>
    <p>Keep exceptional operations in <code>unsafe/</code> behind one safe entry. Declare the path, rule, owner, reason and removal condition with a unique ID in <code>[[hazard]]</code>. Nominate a safe example for the <a href="/status">placement guide</a>.</p>`;
}
