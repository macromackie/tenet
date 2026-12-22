import { expect, test } from "bun:test";
import { Effect } from "effect";
import { ok } from "node:assert";
import {
  ChecklistDoc,
  type Consultation,
  type EntryLink,
  consultationId,
  validateSpan,
} from "../../src/check/index.ts";
import { type Digest, fingerprint, hashBytes } from "../../src/snapshot/index.ts";
import { verifyLinks } from "../../src/storage/entries.ts";
import { get } from "../../src/storage/objects.ts";
import { snapshotIndex } from "../../src/storage/read-index.ts";
import { decode, published } from "../../src/storage/report.ts";
import { check, policy, policyPath, source } from "../check/driver.ts";
import { committed, effectTest } from "../fixture.ts";

const archive = Effect.fnUntraced(function* () {
  const root = yield* committed({ [policyPath]: policy, "src/mail.ts": source });
  const { run } = yield* check(root, { calls: 0 });
  const store = yield* snapshotIndex(root);
  ok(store);
  const { seal, manifest } = published({ store, run });
  const doc = decode({ schema: ChecklistDoc, raw: get({ store, id: seal.document }) });
  return { store, seal, manifest, doc };
});

effectTest(
  "a second consultation must match the prior seal even with a shared result",
  function* () {
    const { store, seal, manifest, doc } = yield* archive();
    const chunk = Buffer.from("result");
    const digest = hashBytes(chunk);
    const result = Buffer.from(
      JSON.stringify({ format: "tenet.result/1", size: chunk.length, chunks: [digest] }),
    );
    const artifact = hashBytes(result);
    const run = "R2";
    function query(call: string, expected: Digest) {
      const body: Omit<Consultation, "id"> = {
        run,
        plan: doc.plan,
        conversation: 1,
        task: 1,
        call,
        owner: 1,
        assignment: null,
        nestedTask: null,
        innerCall: null,
        claims: [],
        kind: "history",
        side: "head",
        request: fingerprint(call),
        source: manifest,
        domain: manifest,
        artifact,
        outcome: "complete",
        history: { run: seal.run, manifest: expected },
      };
      return { ...body, id: consultationId(body) };
    }
    const reads: Digest[] = [];
    function read(id: Digest) {
      reads.push(id);
      return id === digest ? chunk : result;
    }
    function verify(expected: Digest) {
      const consultations = [query("first", manifest), query("second", expected)];
      const current = { ...doc, run, consultations, decisions: [] };
      verifyLinks({ store, read, seal: { ...seal, run }, doc: current, links: [] });
    }
    verify(manifest);
    expect(reads).toEqual([artifact, digest]);
    expect(() => verify(fingerprint("wrong seal"))).toThrow();
  },
);

effectTest("a delivered observation can bind to only one archive link", function* () {
  const { store, seal, doc } = yield* archive();
  const e = doc.evidence.find((item) => item.call === "read");
  ok(e && e.conversation !== null);
  const link: EntryLink = {
    conversation: e.conversation,
    task: e.task,
    call: e.call,
    entry: 1,
    kind: "toolResult",
    worker: "root",
    rows: ["mail"],
    claims: [e.claim],
    artifact: e.excerpt,
    observation: e.id,
    run: doc.run,
    delivery: e.excerpt,
  };
  const delivery = {
    run: doc.run,
    plan: doc.plan,
    conversation: e.conversation,
    task: 1,
    call: "read",
    owner: 1,
    assignment: null,
    consultations: [],
    request: e.source,
    text: e.excerpt,
    refs: [e.id],
    producer: "read",
    handle: null,
    cursor: null,
  };
  const current = { ...doc, evidence: [e], consultations: [], deliveries: [delivery] };
  const verify = (links: EntryLink[]) =>
    verifyLinks({ store, read: (id) => get({ store, id }), seal, doc: current, links });
  verify([link]);
  expect(() => verify([link, { ...link, entry: 2 }])).toThrow("Unbound observation link");
});

test("span validation distinguishes literal replacement characters from invalid UTF-8", () => {
  const loc = { path: "mail.ts", line: 1, column: 2, endLine: 1, endColumn: 3 };
  expect(validateSpan(Buffer.from("\uFEFF\uFFFD"), loc, "\uFFFD", 3, 6)).toBeTrue();
  const malformed = Uint8Array.of(0xef, 0xbb, 0xbf, 0xff);
  expect(validateSpan(malformed, loc, "\uFFFD")).toBeFalse();
});
