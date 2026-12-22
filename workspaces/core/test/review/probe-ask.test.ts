import { test, expect } from "bun:test";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";
import { fake, output, config } from "../tools/probe.ts";
import { assignment, compiler, coordinator, tools, worker } from "./challenge.ts";
import { run, sealed } from "./ask-fixture.ts";
import { parsedResults, fixture, options, pass, reply, script, check } from "./harness.ts";

function inspect(run: string, code: string) {
  return script((ctx) => {
    const [list, read] = parsedResults(ctx);
    if (!list) return reply(call("history_list", { run, row: "typescript@1#explicit-exports" }));
    const link = list.items.find((i: { kind: string }) => i.kind === "probe");
    if (!read) return reply(call("history_read", { run, receipt: link.receipt }));
    if (!read.items.some((d: { code: string }) => d.code === code))
      return fauxAssistantMessage("Missing [H900]");
    return fauxAssistantMessage(
      "The entry point in index.ts has no named exports [" + read.handle + "].",
    );
  });
}
function inspectOutput(run: string, receipt: string, citeOutput: boolean) {
  return script((ctx) => {
    const [diagnostic, stdout] = parsedResults(ctx);
    if (!diagnostic) return reply(call("history_read", { run, receipt }));
    if (!stdout)
      return reply(call("history_read", { run, receipt, artifact: diagnostic.stdout.digest }));
    if (!stdout.text.includes("TS2322")) return fauxAssistantMessage("Missing [H900]");
    const cited = citeOutput ? stdout : diagnostic;
    return fauxAssistantMessage("The type was invalid [" + cited.handle + "].");
  });
}
test.concurrent("a compiler diagnostic points to the worker who received it", async () => {
  using repo = fixture();
  repo.write("tenet.toml", config("typescript@1"));
  repo.write("tsconfig.json", "{}");
  const sandbox = fake(({ argv }) =>
    Effect.succeed(
      argv[0] === "tsc" ? output("mail.ts(1,1): error TS2322: Invalid type.\n", 2) : output(),
    ).pipe(Effect.delay(15)),
  );
  const provider = script((ctx) =>
    tools(ctx).includes("delegate") ? coordinator(ctx) : worker(ctx, false),
  );
  const result = await check(repo.root, provider.stream, options, [], false, "all", sandbox);
  expect(result.diagnostics?.prePublication?.probes?.elapsedMs).toBeGreaterThan(0);
  const finding = result.findings.find((f) => f.clauses.includes("typescript@1#tsc"));
  if (!finding) throw Error("Missing compiler diagnostic");
  const target = result.run + "/" + finding.id;
  const before = sealed(repo.root);
  const receipt = finding.confirmedBy[0];
  if (!receipt) throw Error("Missing compiler receipt");
  const ask = (provider: ReturnType<typeof script>) =>
    run(repo.root, target, provider.stream, "What broke?");
  const [direct, answer, ungrounded] = await Promise.all([
    ask(script(() => fauxAssistantMessage("The type was invalid."))),
    ask(inspectOutput(result.run, receipt, false)),
    ask(inspectOutput(result.run, receipt, true)),
  ]);
  expect(direct.exit).toBe(0);
  expect(direct.citations[0]?.worker).toBe("W1");
  expect(ungrounded.exit).toBe(2);
  expect(answer.exit).toBe(0);
  expect(sealed(repo.root)).toEqual(before);
  expect(answer.citations).toHaveLength(1);
  expect({ ...answer.citations[0] }).toMatchObject({
    worker: "W1",
    finding: finding.id,
    conversation: expect.any(Number),
    call: expect.any(String),
    entry: expect.any(Number),
    artifact: finding.confirmedBy[0],
  });
  expect(answer.answer).toContain(target + " · worker W1 · entry " + answer.citations[0]?.entry);
}, 20000);
test.concurrent("workers can correct a contextual receipt without changing valid citations", async () => {
  using repo = fixture();
  const { sandbox } = compiler(repo);
  let digest = "";
  const errors: string[] = [];
  const provider = script((ctx) => {
    if (tools(ctx).includes("delegate")) return coordinator(ctx);
    const { work, batch } = assignment(ctx);
    const [{ claim }] = work;
    const [probe, policy, file, rejected] = parsedResults(ctx);
    if (!file) return worker(ctx, false);
    const decision = pass(claim, [...policy.refs, ...file.refs]);
    digest = probe.receipt;
    if (rejected) errors.push(...rejected.errors);
    const receipts = rejected ? [] : [digest];
    return reply(call("report", { batch, decisions: [{ ...decision, receipts }], final: true }));
  });
  const result = await check(repo.root, provider.stream, options, [], false, "all", sandbox);
  expect(errors).toHaveLength(1);
  expect(errors[0]).toContain(digest);
  expect(errors[0]).toMatch(/expected.*\[\].*unexpected/iu);
  expect(errors[0]).not.toMatch(/policy/iu);
  expect(result.exit).toBe(0);
}, 20000);

function native(ctx: TranscriptContext, batch: boolean) {
  const [list, ...rest] = parsedResults(ctx);
  if (!list) return reply(call("checklist", {}));
  if (rest.length) return fauxAssistantMessage("Probes settled");
  const targets = [...list.probes.map(({ id }: { id: string }) => id), ...list.undeliveredReceipts];
  if (batch) return reply(call("probe", { targets, wait: true }));
  return reply(...targets.map((target) => call("probe", { target, wait: true })));
}
for (const batch of [false, true])
  test.concurrent(
    "native findings cite the sealed probe call and receipt, batch=" + batch,
    async () => {
      using repo = fixture();
      repo.write(
        "tenet.toml",
        'version=1\n[pack]\nuse=["typescript@1"]\n[policy]\nprofile="strict"',
      );
      repo.write("index.ts", "const internal = 1;\nexport {};\n");
      const probeOnly = script((ctx) => native(ctx, batch));
      const r = await check(repo.root, probeOnly.stream, options);
      const finding = r.findings.find((f) => f.clauses.includes("typescript@1#explicit-exports"));
      if (!finding) throw Error("Missing native diagnostic");
      const target = r.run + "/" + finding.id;
      const before = sealed(repo.root);
      const f = inspect(r.run, finding.code);
      const [direct, answer] = await Promise.all([
        run(
          repo.root,
          target,
          script(() => fauxAssistantMessage("The named exports are missing.")).stream,
          "What failed?",
        ),
        run(repo.root, target, f.stream, "What broke?"),
      ]);
      expect(direct.exit).toBe(0);
      expect(direct.citations[0]).toMatchObject({
        finding: finding.id,
        worker: "root",
        call: expect.any(String),
        entry: expect.any(Number),
        conversation: 1,
      });
      expect(answer.exit).toBe(0);
      expect(answer.spend.requests).toBe(3);
      expect(answer.citations[0]?.worker).toBe("root");
      expect(answer.citations[0]?.call).toBeString();
      expect(String(answer.citations[0]?.artifact)).toBe(finding.confirmedBy[0] ?? "");
      for (const citation of answer.citations) {
        expect(citation.entry).not.toBeNull();
        expect(answer.answer).toContain(
          target + " · worker root · entry " + citation.entry + " · " + citation.artifact,
        );
      }
      expect(sealed(repo.root)).toEqual(before);
    },
    15000,
  );
