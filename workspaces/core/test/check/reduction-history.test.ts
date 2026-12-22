import { expect, test } from "bun:test";
import { hashBytes } from "../../src/snapshot/index.ts";
import * as C from "../../src/check/index.ts";
import { measure, start, plan, menu, assign, observation } from "./reduction-history.ts";

test("10,000 journal operations preserve sealed checklist bytes", () => {
  const { doc } = measure(C.reduce);
  expect(doc.operations).toHaveLength(10000);
  // These digests pin both JSON field order and the canonical archive from 0acd32fb3.
  expect(hashBytes(Buffer.from(JSON.stringify(doc)))).toBe(
    "b3:35d2e3fb93f409d934e52bbb89ad00e3694fcb9b4702e6d2731fc24cfc93b01d",
  );
  expect(hashBytes(C.bytes(doc))).toBe(
    "b3:c9de0bdc20a5ffdb24337df09d735c6ab31b4c780e8f9e46d47170c06b27ac2c",
  );
});

test("branches from a retained checkpoint isolate deliveries, evidence and retry keys", () => {
  const claim = start.claims[0];
  if (!claim) throw Error("Missing claim");
  const begin = C.host("R1", { kind: "begin", parts: [C.part(claim)] }, 1);
  const running = C.reduce(plan, menu, start, begin).doc;
  let base = C.reduce(plan, menu, running, assign(claim, 2)).doc;
  for (let i = 2; i < 132; i++) {
    for (const op of observation(i, claim, 2)) base = C.reduce(plan, menu, base, op).doc;
  }
  expect(base.evidence).toHaveLength(130);
  const [left, observeLeft] = observation(0, claim, 2);
  const [right, observeRight] = observation(1, claim, 2);
  const checkpoint = C.reduce(plan, menu, base, left).doc;
  const before = JSON.stringify(checkpoint);
  const a = C.reduce(plan, menu, checkpoint, observeLeft);
  const b = C.reduce(plan, menu, checkpoint, right);
  const other = C.reduce(plan, menu, b.doc, observeRight);
  expect(a.reply.ids).toEqual(["E1"]);
  expect(other.reply.ids).toEqual(["E2"]);
  expect(other.doc.claims[0]?.evidence.at(-1)).toBe("E2");
  expect(a.doc.deliveries?.at(-1)?.call).toBe("read0");
  expect(C.reduce(plan, menu, a.doc, observeRight).reply.ok).toBeFalse();
  expect(C.reduce(plan, menu, a.doc, observeLeft).reply).toBe(a.reply);
  expect(C.reduce(plan, menu, other.doc, observeLeft).reply.ids).toEqual(["E1"]);
  expect(JSON.stringify(checkpoint)).toBe(before);
});
