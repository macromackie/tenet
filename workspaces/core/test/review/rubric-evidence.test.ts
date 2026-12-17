import { expect, test } from "bun:test";
import { Effect } from "effect";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { fixture, verifier } from "../check/driver.ts";
import { openProject } from "../../src/contracts/index.ts";
import { rubricPlan } from "../../src/check/rubric-plan.ts";
import {
  maintenance,
  MaintenanceReceipt,
  comparison,
  decodeReceipt,
} from "../../src/check/maintenance.ts";
import { criteria } from "../../src/check/rubric.ts";
import { capture, fingerprint } from "../../src/snapshot/index.ts";
import { evidencePacket, Packet, type Site } from "../../src/check/rubric-evidence.ts";
import { at, start } from "../../src/check/hotspots.ts";
import { parseAnswer } from "../../src/review/rubric-task.ts";

test("merge overlapping windows before filling slots and reserve the consumer", async () => {
  const source = "export function send(ok){return ok}";
  using repo = fixture((root) => {
    writeFileSync(join(root, "src/mail.ts"), source);
    writeFileSync(join(root, "client.ts"), "send(true)\nsend(hidden)");
    for (let i = 0; i < 9; i++) writeFileSync(join(root, i + ".ts"), "send(false)");
  });
  const { head } = await Effect.runPromise(capture(repo.root, null));
  const locations: Site[] = [
    ...Array.from(Array(10).keys(), (i) => ({
      ...start("src/mail.ts"),
      role: "subject" as const,
      column: i + 1,
      endColumn: i === 9 ? source.length + 1 : 17,
    })),
    { ...start(".env"), role: "consumer" },
    { ...start("absent.ts"), role: "consumer" },
    ...Array.from(Array(9).keys(), (i) => ({ ...start(i + ".ts"), role: "peer" as const })),
    { ...start("client.ts"), endColumn: 11, role: "consumer" },
  ];
  const packet = await Effect.runPromise(
    evidencePacket(head, {
      criterion: "decision-owner",
      subject: "send",
      facts: [],
      counterevidence: [],
      locations,
    }),
  );
  expect(packet.excerpts).toHaveLength(8);
  expect(packet.omissions).toEqual({ duplicate: 9, sensitive: 1, unavailable: 1, capacity: 3 });
  const [subject, consumer, peer] = packet.excerpts;
  expect(subject).toMatchObject({ role: "subject", quote: source });
  expect(consumer).toMatchObject({ role: "consumer", quote: "send(true)" });
  expect(peer?.role).toBe("peer");
  expect(
    Packet.missing({ ...packet, excerpts: packet.excerpts.filter((e) => e !== consumer) }),
  ).toEqual(["consumer"]);
  expectVotes(packet);
});

function expectVotes(packet: Packet) {
  const [subject, consumer, peer] = packet.excerpts;
  if (!subject || !consumer || !peer) throw new Error("missing excerpt");
  const vote = {
    kind: "judgment",
    value: 1,
    refs: [subject.ref, consumer.ref],
    reason: "The sender returns `return ok` to the caller.",
    counterexample: "A caller using `send(true)` cannot receive a false result.",
  } as const;
  const parse = (change: object) => parseAnswer(JSON.stringify({ ...vote, ...change }), packet);
  expect(parse({})).toEqual({ answer: vote });
  const direct = {
    reason: "send returns the caller’s boolean input.",
    counterexample:
      "After permission expires, `send(true)` returns the same boolean input and enables delivery.",
  };
  expect(parse(direct)).toEqual({ answer: { ...vote, ...direct } });
  expect(parse({ refs: [peer.ref] })).toMatchObject({ rejection: "peer-only-evidence" });
  expect(parse({ refs: ["foreign"] })).toMatchObject({ rejection: "unknown-reference" });
  expect(parse({ refs: [...vote.refs, subject.ref] })).toMatchObject({
    rejection: "unsupported-answer",
  });
  expect(parse({ counterexample: "!!!" })).toMatchObject({ rejection: "placeholder-text" });
  for (const refs of [[consumer.ref, peer.ref], [subject.ref]]) {
    expect(parse({ refs })).toMatchObject({ rejection: "missing-evidence" });
  }
  for (const change of [
    { reason: "Only the peer calls `send(false)`." },
    { reason: "The sender `ｓｅｎｄ` lets the caller override the boolean decision." },
    { counterexample: vote.counterexample + " It returns `missing`." },
    { counterexample: vote.counterexample + " It also calls `send(hidden)`." },
    { reason: vote.reason + " It handles “unknown”." },
    { reason: "The sender uses `send(ok) to enable delivery." },
  ])
    expect(parse(change)).toMatchObject({ rejection: "unmatched-quote" });

  for (const change of unsupported(subject.ref, vote.reason))
    expect(parse(change)).toMatchObject({ rejection: "ungrounded-explanation" });
}

function unsupported(ref: string, reason: string) {
  return [
    { reason: "The subject includes `send`." },
    { reason: "`export` lets the caller override the boolean decision." },
    { reason: "`sen` lets the caller override the boolean decision." },
    { reason: "`send(` lets the caller override the boolean decision." },
    { reason: "`send(ok` lets the caller override the boolean decision." },
    { reason: "`send` apple banana." },
    { reason: "`send` does what it is supposed to do." },
    { reason: "`send` clearly supports the conclusion." },
    { reason: "The evidence for `send` meets expectations." },
    { reason: "The subject `send` meets the specified requirements as expected." },
    { counterexample: "The caller `send(true)` could have some issues at runtime." },
    { counterexample: "The consumer calls `send(true)`." },
    { counterexample: "`send(true)` has an observable consequence in certain situations." },
    { reason: "`send(true)` lets the caller override the boolean decision." },
    { reason: "The sender returns " + ref + " to the caller." },
    { counterexample: "The call `send(true)` could go wrong." },
    { counterexample: reason },
    { counterexample: "Failed guarantee: ＴＨＥ sender returns `send(true)` to the caller!" },
    { counterexample: "When `return ok` runs it leaks a handle." },
  ];
}

test("another export is not a decision consumer and adjacent assertions retain separate roles", async () => {
  using repo = fixture((root) => {
    writeFileSync(
      join(root, "src/mail.ts"),
      "export function send(ok:boolean){if(ok)return 1;return 0}\nexport const other=1",
    );
    writeFileSync(join(root, "src/client.ts"), "import {other} from './mail'; use(other)");
    writeFileSync(
      join(root, "src/mail.test.ts"),
      [
        'import {test,expect} from "bun:test";',
        'test("first",()=>expect(1).toBe(1));',
        'test("second",()=>expect(1).toBe(1));',
      ].join("\n"),
    );
  });
  const plan = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { head } = yield* openProject({ root: repo.root, base: null }, []);
        const path = "src/mail.test.ts";
        const assertions = (yield* head.graph.testFacts(path)).value.flatMap((t) => t.assertions);
        const locations = assertions.map((a) => at(a.at));
        const common = { facts: [], counterevidence: [] };
        return yield* rubricPlan(
          head.snapshot,
          [
            {
              ...common,
              criterion: "decision-owner",
              subject: "src/mail.ts#send",
              locations: [start("src/mail.ts")],
            },
            { ...common, criterion: "durable-test", subject: path, locations },
          ],
          [],
          head,
        );
      }),
    ),
  );
  const [owner, tests] = plan.packets;
  if (!owner || !tests) throw new Error("Missing sample");
  expect(Packet.missing(owner)).toEqual(["consumer"]);
  expect(tests.excerpts.map((e) => e.role)).toEqual(["subject", "test"]);
  expect(tests.excerpts[0]?.quote.match(/expect/gu)).toHaveLength(1);
});

test("direct maintenance submissions cannot bypass grounding or turn a gap into a dispute", async () => {
  using repo = fixture((root) => {
    writeFileSync(join(root, "src/mail.ts"), "export function send(ok){return ok}");
    writeFileSync(join(root, "client.ts"), "send(true)");
    writeFileSync(join(root, "peer.ts"), "send(false)");
  });
  const { head } = await Effect.runPromise(capture(repo.root, null));
  const plan = await Effect.runPromise(
    rubricPlan(head, [
      {
        criterion: "decision-owner",
        subject: "send",
        facts: [],
        counterevidence: [],
        locations: [start("src/mail.ts"), { ...start("client.ts"), role: "consumer" }],
        peers: [start("peer.ts")],
      },
    ]),
  );
  const [subject, consumer, peer] = plan.packets[0]?.excerpts ?? [];
  if (!subject || !consumer || !peer) throw new Error("Missing assignment");
  const inputs = { snapshot: head.id, verifier, history: null, policy: fingerprint("policy") };
  const judge = (change: object) => {
    const responses = plan.tasks.map((t, i) => ({
      task: t.id,
      entry: i,
      conversation: i,
      submission: i,
      answer: {
        kind: "judgment",
        value: i,
        refs: [subject.ref, consumer.ref],
        reason: "`send` exposes the caller’s boolean decision directly.",
        counterexample: "Passing `send(true)` bypasses the permission check.",
        ...(i === 0 ? change : {}),
      },
    }));
    return Effect.runSync(maintenance(inputs, plan, responses)).receipt;
  };
  checkOutcomes(judge, peer.ref);
});

function checkOutcomes(judge: (change: object) => MaintenanceReceipt, peer: string) {
  const rejected = judge({ refs: [peer] });
  expect(rejected.results[0]?.audit?.fast).toMatchObject({
    state: "rejected",
    reason: "unsupported-answer",
    rationale: "peer-only-evidence",
  });
  expect(rejected.score).toMatchObject({ gaps: 1, disputed: 0, basisPoints: null });
  expect(
    judge({ reason: "Single owner of `export`", counterexample: "No bypass" }).score.gaps,
  ).toBe(1);
  const disputed = judge({});
  expect(disputed.score).toMatchObject({ gaps: 0, disputed: 1, basisPoints: null });
  expect(disputed.results[0]?.audit?.decision.reason).toBe("disagreement");
  expect(judge({ value: 1 }).score.basisPoints).toBe(10000);
  checkGeneration(disputed);
}

function checkGeneration(receipt: MaintenanceReceipt) {
  const rubric = fingerprint(["tenet.rubric/2", criteria]);
  const { sampler, policy, verifier } = receipt;
  const cohort = fingerprint(["whole-tree/1", rubric, sampler, policy, verifier]);
  const prior = Effect.runSync(decodeReceipt({ ...receipt, rubric, cohort }));
  expect(MaintenanceReceipt.compatible(prior)).toBeFalse();
  const history = {
    scope: "all",
    run: "R1",
    seal: fingerprint("prior"),
    verified: true,
    receipt: prior,
  } as const;
  expect(comparison(receipt, [history]).trendAvailability.reason).toBe("incompatible-cohort");
}
