import { parsedResults, check, fixture, pass, reply, script } from "./harness.ts";
import { expect, test } from "bun:test";
import { fauxAssistantMessage, fauxToolCall as call } from "@earendil-works/pi-ai";
import { Effect } from "effect";
import { commit, directory } from "../fixture.ts";
import { config } from "../tools/probe.ts";
import { assignment, coordinator, tools } from "./challenge.ts";
import { Roots } from "../../src/check/history/sealed-run.ts";
import {
  ChecklistDoc,
  missingEvidence,
  parse,
  records,
  verifyRecord,
} from "../../src/check/index.ts";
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
  const rule = plan.claims.find((r) => r.id === policy.claim);
  const file = doc.evidence.find((e) => e.kind === "file" && e.location?.path === "mail.ts");
  if (!rule || !file?.location) throw Error("Missing mail evidence");
  const paths = [".contracts/mail/CONTRACT.md", ".contracts/other/CONTRACT.md", "tenet.toml"];
  const triggered = { ...plan, sets: plan.sets, paths: [...plan.paths, { id: rule.id, paths }] };
  for (const path of paths) {
    const echo = { ...file, location: { ...file.location, path } };
    expect(missingEvidence(triggered, { ...rule, impact: rule.id }, [policy, echo])).toEqual([
      "governed file or search",
    ]);
  }
  for (const candidate of doc.evidence.filter((e) => e.kind !== "policy")) {
    const decisions = doc.decisions.map((d) => ({ ...d, refs: [policy.id, candidate.id] }));
    const verified = verifyRecord({ doc: { ...doc, decisions }, report, plan, menu, roots });
    expect(verified).toBe(candidate.location?.path === "mail.ts");
  }
});

const maintenance = ".contracts/contract-maintenance/CONTRACT.md";
for (const path of [".contracts/other/notes.md", maintenance, "tenet.toml"]) {
  test.concurrent(
    "contract maintenance needs a separate source observation of " + path,
    async () => {
      using repo = directory();
      repo.write(
        maintenance,
        `---
id: contract-maintenance
kind: machine
owner: team
governs: [".contracts/**/*.md", "tenet.toml"]
---
## Ownership {#owner}
Record the owner.`,
      );
      repo.write("tenet.toml", config());
      if (path.endsWith("notes.md")) repo.write(path, "owner: team");
      const claim = "C1";
      let error = "";
      const provider = script((ctx) => {
        const [policy, source, rejected] = parsedResults(ctx);
        if (!policy)
          return reply(
            call("read", { claim, kind: "policy" }),
            path === "tenet.toml"
              ? call("search", { claim, side: "head", scope: path, term: "version" })
              : call("read", { claim, kind: "file", path }),
          );
        if (!rejected) return reply(call("finish", { decide: [pass(claim, policy.refs)] }));
        error = rejected.errors[0];
        return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...source.refs])] }));
      });
      const report = await check(repo.root, provider.stream);
      expect(report.exit, JSON.stringify(report.gaps)).toBe(0);
      expect(error).toContain(path);
      expect((await check(repo.root, provider.stream)).replayedFrom).toBe(report.run);
    },
  );
}

test.concurrent("report identifies missing fields, policy refs and unusable source reads", async () => {
  using repo = fixture();
  commit(repo.root);
  repo.write("mail.ts", "//" + "x".repeat(16000));
  const errors: string[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { batch, work } = assignment(ctx);
    const claim = work[0].claim;
    const file = { claim, kind: "file", path: "mail.ts" };
    const [policy, base, first, last, ...attempts] = parsedResults(ctx);
    if (!policy)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("read", { ...file, side: "base" }),
        call("read", file),
      );
    if (!last)
      return reply(call("read_tool_result", { handle: first.handle, cursor: first.cursor }));
    const decision = pass(claim, [...policy.refs, ...first.refs, ...last.refs]);
    const retry = [
      { ...pass(claim, []), reason: " " },
      pass(claim, first.refs),
      { ...decision, counterexample: " " },
      pass(claim, [...policy.refs, ...base.refs]),
      pass(claim, [...policy.refs, ...first.refs]),
    ];
    if (attempts.length) errors.push(attempts.at(-1).errors[0]);
    const decisions = [retry[attempts.length] ?? decision];
    return reply(call("report", { batch, decisions, final: true }));
  });
  const report = await check(repo.root, provider.stream);
  expect(report.exit).toBe(0);
  expect(errors[0]).toMatch(/reason.*head \.contracts\/mail\/CONTRACT.md E\d+/u);
  expect(errors[1]).toMatch(/policy on head.*head \.contracts\/mail\/CONTRACT.md E\d+/u);
  expect(errors[2]).toContain("counterexample");
  expect(errors[3]).toMatch(/head.*mail\.ts.*wrong side/iu);
  expect(errors[4]).toMatch(/head.*mail\.ts.*truncated/iu);
}, 20000);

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
