import { parsedResults, check, fixture, pass, reply, script } from "./harness.ts";
import { expect, test } from "bun:test";
import { fauxAssistantMessage, fauxToolCall as call } from "@earendil-works/pi-ai";
import { Effect } from "effect";
import { Roots } from "../../src/check/history/sealed-run.ts";
import { ChecklistDoc, parse, records, verifyRecord } from "../../src/check/index.ts";
import { ChecklistPlan } from "../../src/contracts/index.ts";
import { openHistory } from "../../src/storage/index.ts";
import { privateInput } from "../../src/check/evidence/disclosure.ts";
import { redact } from "../../src/review/journal/review-errors.ts";

test.concurrent("an empty previous diff, a policy echo and an empty search cannot prove behavior", async () => {
  using repo = fixture();
  const idle = script(() => fauxAssistantMessage("Waiting"));
  await check(repo.root, idle.stream);
  const f = script((ctx) => {
    const seen = parsedResults(ctx);
    const claim = "C1";
    if (!seen.length)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("read", { claim, kind: "diff", from: "previous" }),
        call("read", { claim, kind: "file", path: ".contracts/mail/CONTRACT.md" }),
        call("search", { claim, side: "head", term: "missing" }),
        call("read", { claim, kind: "file", path: "mail.ts" }),
      );
    expect(seen[1].items).toEqual([]);
    const candidate = seen[seen.length - 4];
    return reply(call("finish", { decide: [pass(claim, [...seen[0].refs, ...candidate.refs])] }));
  });
  const r = await check(repo.root, f.stream);
  expect(r.exit).toBe(0);
  expect(r.spend.requests).toBe(5);
  await Effect.runPromise(Effect.scoped(verifyPairs(repo.root, r.run)));
});

const verifyPairs = Effect.fnUntraced(function* (root: string, run: string) {
  const archive = yield* (yield* openHistory(root)).read(run);
  const { seal, report } = archive;
  const doc = yield* parse(ChecklistDoc, yield* archive.get(seal.document));
  const plan = yield* parse(ChecklistPlan, yield* archive.get(seal.plan));
  const menu = yield* parse(records.menu, yield* archive.get(seal.menu));
  const roots = yield* parse(Roots, yield* archive.get(seal.dependencyRoots));
  expect(verifyRecord({ doc, report, plan, menu, roots })).toBeTrue();
  const policy = doc.evidence.find((e) => e.kind === "policy");
  if (!policy) throw Error("Missing policy");
  for (const candidate of doc.evidence.filter((e) => e.kind !== "policy")) {
    const decisions = doc.decisions.map((d) => ({ ...d, refs: [policy.id, candidate.id] }));
    const verified = verifyRecord({ doc: { ...doc, decisions }, report, plan, menu, roots });
    expect(verified).toBe(candidate.location?.path === "mail.ts");
  }
});

test.concurrent("scoped search binds negative results without invalidating unrelated changes", async () => {
  using repo = fixture();
  const f = script((ctx) => {
    const seen = parsedResults(ctx);
    const claim = "C1";
    if (!seen.length)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("read", { claim, kind: "file", path: "mail.ts" }),
        call("search", { claim, side: "head", term: "retry", scope: "notes.txt" }),
      );
    return reply(
      call("finish", {
        decide: [
          pass(
            claim,
            seen.flatMap((r) => r.refs),
          ),
        ],
      }),
    );
  });
  const run = () => check(repo.root, f.stream);
  expect((await run()).exit).toBe(0);
  repo.write("unused.txt", "retry");
  expect((await run()).counts.unchanged).toBe(1);
  repo.write("notes.txt", "retry");
  const warm = await run();
  expect(warm.counts.pass).toBe(1);
  expect(warm.exit).toBe((await check(repo.root, f.stream, undefined, [], true)).exit);
});

test("OAuth test code stays readable while credential values are withheld", () => {
  const code = [
    "type Session = { accessToken: OAuthAccessToken, refreshToken: string | undefined };",
    "const accessToken = connection.accessToken;",
    "accessToken: OAuthAccessToken",
    "clientSecret: connection.clientSecret",
    "refreshToken = session.refreshToken",
    "token: undefined",
    "  EXO_MECHANE_CLIENT_SECRET: 'registered client',",
    "  expect(bearer).toBe('Bearer registered client');",
    "const cookie = request.headers.get('cookie');",
    "const clientSecret = process.env.CLIENT_SECRET;",
    "const authorization = makeAuthorizationHeader(accessToken);",
    "expect({ token: session.accessToken }).toEqual({ token: accessToken });",
  ].join("\n");
  expect(redact(code)).toBe(code);
  for (const value of [
    'const apiKey = "abcdefghijk12345";',
    "Authorization: Bearer abcdefghijk12345",
    "password=abcdefghijk12345",
    "  api_key: abcdefghijk12345",
    "const secret = 'sk-abcdefghijk12345';",
    'const password = "test the abcdefghijk12345";',
    "Cookie: session=abcdefghijk12345; SameSite=Lax",
    ["-----BEGIN PRIVATE KEY-----", "abcdefghijk" + "12345", "-----END PRIVATE KEY-----"].join(
      "\n",
    ),
  ])
    expect(redact(value)).not.toContain("abcdefghijk12345");
});

test("a quoted dummy PEM in a frozen revision cannot mask a second credential", () => {
  const block = (body: string) =>
    JSON.stringify(["-----BEGIN PRIVATE KEY-----", body, "-----END PRIVATE KEY-----"].join("\n"));
  const dummy = block("abcdefghijk12345");
  const inspect = (value: string) => privateInput("fixture.ts", Buffer.from(value));
  expect(inspect(dummy)).toBeFalse();
  expect(inspect(dummy + ", " + block("Z".repeat(16)))).toBeTrue();
  expect(inspect(block("abcdefghijk12345" + "Z".repeat(32)))).toBeTrue();
});
