import { block } from "../src/render.ts";

export function architecture() {
  return `<p>Tenet freezes the Git comparison, code and policy. Each module imports only declared dependencies earlier in this order.</p>
    ${block(`snapshot → graph → contracts
         → sandbox → tools → check
         → review → storage → cli`)}
    <h2>One checklist</h2>
    <p>Tools and reviewers run concurrently. Claims share compiler results. The terminal shows committed updates, counting each row once. Text, JSON and Actions share one report.</p>
    <h2>Architectural campaigns</h2>
    <p>Audits rank up to five campaigns. Check the counterevidence. Features that repeatedly edit a dispatcher might own their retry decisions while sharing registration. The <a href="/check">rubric</a> scores maintenance separately.</p>
    <h2>After a move</h2>
    <p>Moving the <a href="/quickstart">helper</a> changes imports. Tenet compares your edit with the last check as well as the Git base. New callers can reopen prior passes. Keep <code>.tenet/v2/</code> private. Deleting it loses evidence, follow-ups and reuse.</p>`;
}
