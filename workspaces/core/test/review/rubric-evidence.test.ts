import { expect, test } from "bun:test";
import { Effect } from "effect";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { fixture } from "../check/driver.ts";
import { openProject } from "../../src/contracts/index.ts";
import { rubricPlan } from "../../src/check/rubric-plan.ts";
import { capture } from "../../src/snapshot/index.ts";
import { evidencePacket, Packet, type Site } from "../../src/check/rubric-evidence.ts";
import { at, start } from "../../src/check/hotspots.ts";
import { parseAnswer } from "../../src/review/rubric-task.ts";

test("merge overlapping windows before filling slots and reserve the consumer", async () => {
  const source = "export function send(ok){return ok}";
  using repo = fixture((root) => {
    writeFileSync(join(root, "src/mail.ts"), source);
    writeFileSync(join(root, "client.ts"), "send(true)");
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
    { ...start("client.ts"), role: "consumer" },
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
    counterexample: "A false input cannot return true.",
  } as const;
  const parse = (change: object) => parseAnswer(JSON.stringify({ ...vote, ...change }), packet);
  expect(parse({})).toEqual({ answer: vote });
  for (const change of [
    { refs: [peer.ref] },
    { refs: [consumer.ref, peer.ref] },
    { refs: [subject.ref] },
    { reason: "Only the peer calls `send(false)`." },
    { counterexample: "It returns `missing`." },
    { refs: [subject.ref, consumer.ref, subject.ref] },
    { counterexample: "!!!" },
  ])
    expect(parse(change)).toMatchObject({ rejection: "unsupported-answer" });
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
