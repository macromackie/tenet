import { expect, test } from "bun:test";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import { commit } from "../fixture.ts";
import { assignment, tools } from "./challenge.ts";
import { check, fixture, options, parsedResults, pass, reply, script } from "./harness.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";

const path = ".contracts/mail/CONTRACT.md";
const header =
  '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Delivery {#send}\n';
const obligation = "Send at most once.";
const weaker = "Sending twice is allowed.";
const equivalence = { authority: "team", obligations: "Both policies prohibit a second send." };
type Item = { id: string; scope: string };
function inspect(items: Item[]) {
  return reply(
    call("probe", { pending: true, wait: true }),
    ...items.flatMap(({ id: claim, scope }) =>
      scope === "equivalence"
        ? [
            call("read", { kind: "policy", claim, side: "base" }),
            call("read", { kind: "policy", claim, side: "head" }),
          ]
        : [
            call("read", { kind: "policy", claim }),
            call("read", { kind: "file", claim, path: "mail.ts" }),
          ],
    ),
  );
}
function violation(claim: string, refs: string[], head: string) {
  const endColumn = weaker.length + 1;
  const location = { path, line: 8, column: 1, endLine: 8, endColumn };
  const defect = {
    subject: "mail#send",
    anchor: weaker,
    location,
    code: "duplicate-send",
    observed: "Two sends are permitted",
    expected: "At most one",
    consequence: "Duplicate messages",
    guidance: "Preserve the limit",
  };
  const span = { ref: head, startLine: 8, startColumn: 1, endLine: 8, endColumn, quote: weaker };
  return {
    claim,
    outcome: "proposeFailure",
    reason: "A retry can send twice",
    defects: [defect],
    refs: [...refs, span],
  };
}
function challenge(ctx: TranscriptContext) {
  const { batch, work } = assignment(ctx);
  const [page] = parsedResults(ctx);
  if (!page) return reply(call("policy", { claim: work[0].claim, all: true }));
  const { refs } = page;
  const head = page.items.find((item: { side: string }) => item.side === "head").ref;
  return reply(
    call("report", { batch, final: true, decisions: [violation(work[0].claim, refs, head)] }),
  );
}

function finish(state: {
  confirmed: string[];
  openProposals: string[];
  pendingProbes: string[];
  acceptableDecisions: string[];
  settledDecisions: string[];
}) {
  if (
    state.confirmed.length !== 1 ||
    state.openProposals.length ||
    state.pendingProbes.length ||
    state.settledDecisions.length < 2
  )
    throw Error("Unsettled challenge");
  return reply(
    call("finish", state.acceptableDecisions.length ? { accept: state.acceptableDecisions } : {}),
  );
}
function coordinate(ctx: TranscriptContext, weak: boolean) {
  const [list, probes, ...rest] = parsedResults(ctx);
  if (!list) return reply(call("checklist", {}));
  const items: Item[] = list.items;
  if (!probes) return inspect(items);
  const attempt = rest.length - items.length * 2;
  if (weak && attempt === 1)
    return reply(call("delegate", { proposal: rest.at(-1).challenges[0] }));
  if (weak && attempt === 2) return finish(rest.at(-1));
  const decide = items.map(({ id, scope }, i) => {
    const before = rest[2 * i].refs;
    const after = rest[2 * i + 1].refs;
    const refs = [...before, ...after];
    if (scope !== "equivalence") return pass(id, refs);
    if (weak) return violation(id, refs, after[0]);
    const proof = { ...pass(id, refs), equivalence };
    if (attempt === 0) return { ...proof, refs: after };
    if (attempt === 1) return { ...proof, equivalence: { ...equivalence, authority: "proposed" } };
    if (attempt === 2) return { ...proof, equivalence: { ...equivalence, obligations: " " } };
    if (attempt === 3) return { ...proof, counterexample: " " };
    return proof;
  });
  return reply(call(weak ? "update" : "finish", { decide }));
}

for (const weak of [false, true]) {
  test.concurrent(
    weak
      ? "unauthorized weakening needs independent confirmation and blocks as worsened"
      : "equivalence needs both frozen policies and trusted authority without an implementation path",
    async () => {
      using repo = fixture();
      commit(repo.root);
      repo.write(path, header + (weak ? weaker : obligation));
      const events: ChecklistDoc[] = [];
      const f = script((ctx) =>
        tools(ctx).includes("delegate") ? coordinate(ctx, weak) : challenge(ctx),
      );
      const r = await check(repo.root, f.stream, options, events, false, "changed");
      expect(r.exit).toBe(weak ? 1 : 0);
      expect(r.complete).toBeTrue();
      const doc = events.at(-1);
      if (weak) {
        expect(
          events.some((d) => d.proposals[0]?.status === "open" && !d.findings.length),
        ).toBeTrue();
        expect(doc?.proposals[0]?.status).toBe("confirmed");
        expect(doc?.operations.filter((o) => !o.reply.ok)).toEqual([]);
        expect(r.findings[0]).toMatchObject({
          blocking: true,
          status: "new",
          comparison: { basis: "worsened" },
        });
      } else {
        expect(doc?.operations.flatMap((o) => o.reply.errors)).toEqual([
          expect.stringContaining("base " + path),
          expect.stringContaining('equivalence.authority to "team"'),
          expect.stringContaining("equivalence.obligations"),
          expect.stringContaining("counterexample"),
        ]);
        const proof = doc?.decisions.find((d) => d.equivalence);
        expect(doc?.evidence.filter((e) => proof?.refs.includes(e.id)).map((e) => e.kind)).toEqual([
          "policy",
          "policy",
        ]);
        expect((await check(repo.root, f.stream, options, [], false, "changed")).replayedFrom).toBe(
          r.run,
        );
      }
    },
    30000,
  );
}
