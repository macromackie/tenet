import { Effect, Fiber, Exit as FxExit, Cause } from "effect";
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import * as Pi from "@earendil-works/pi-ai";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReviewProvider } from "../src/review/index.ts";
import { version } from "../package.json";
import schema from "../schemas/ask.schema.json";
import checkSchema from "../schemas/check.schema.json";
import { main, type Exit } from "../src/cli/index.ts";
import * as policy from "../src/cli/review.ts";
import type * as E from "../src/evidence/index.ts";
import { openStore } from "../src/storage/index.ts";

const valid = new Ajv2020({ strict: true }).compile<E.AskReport>(schema);
const validCheck = new Ajv2020({ strict: true }).compile<E.CheckReport>(checkSchema);
const clause = "universal@1#file-ceiling";
const source = "export const flag = false;\n";
const question = "Can I move this helper into kernel?";
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-ask-cli-"));
});
let cancel: () => void;
let model: ReviewProvider = {};
afterEach(() => {
  model = {};
  mock.restore();
  fs.rmSync(root, { recursive: true, force: true });
});

function tree() {
  const entries = fs.readdirSync(root, { recursive: true, encoding: "utf8" });
  return entries.sort().map((path) => {
    const file = join(root, path);
    return [path, fs.statSync(file).isFile() ? fs.readFileSync(file).toString("base64") : null];
  });
}

async function invoke(args: string[], expected: Exit = 0) {
  let out = "";
  let err = "";
  const fiber = Effect.runFork(
    main(
      args,
      version,
      {
        cwd: () => root,
        out(line) {
          out += line;
        },
        err(line) {
          err += line;
        },
      },
      { provider: model },
    ),
  );
  cancel = () => Effect.runFork(Fiber.interrupt(fiber));
  const exit = await Effect.runPromise(Fiber.await(fiber));
  if (FxExit.isFailure(exit)) expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  const code = FxExit.isSuccess(exit) ? exit.value : 130;
  expect(code, err || out.slice(0, 300)).toBe(expected);
  return { out, err };
}

async function check(broken = true, full = false) {
  fs.writeFileSync(
    join(root, "tenet.toml"),
    'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"\n',
  );
  fs.writeFileSync(join(root, "flag.ts"), source + (broken ? "// line\n".repeat(301) : ""));
  const args = ["check", "--all", "--json"];
  if (!full) args.push("--mechanical");
  const { out } = await invoke(args, broken ? 1 : 0);
  const report: unknown = JSON.parse(out);
  if (!validCheck(report)) throw new Error(JSON.stringify(validCheck.errors));
  return report;
}

function answer(out: string) {
  const value: unknown = JSON.parse(out);
  if (!valid(value)) throw new Error(JSON.stringify(valid.errors));
  expect(out).toBe(JSON.stringify(value) + "\n");
  expect(value.new_checks).toEqual([]);
  return value;
}

test("mechanical answers resolve exact findings, runs and the latest clause without writes", async () => {
  const provider = spyOn(policy, "reviewOptions").mockReturnValue(Effect.succeed(undefined));
  const { run, snapshot, findings } = await check();
  const [finding] = findings;
  if (!finding) throw new Error("Missing violation");
  fs.writeFileSync(join(root, "flag.ts"), "LIVE_ONLY");
  const before = tree();
  for (const target of [finding.ask, run, clause, "universal@1"]) {
    const { out, err } = await invoke(["ask", target, "--json"]);
    expect(err).toBe("");
    const report = answer(out);
    expect(report.original).toEqual({
      run,
      snapshot,
      clause,
      finding: finding.id,
      evidence: finding.evidence,
    });
    expect(report.answer).toContain("Keep production sources at or below 300 lines.");
    const text = await invoke(["ask", target, "--format", "text"]);
    expect(text.out).toContain(snapshot);
    expect(text.out).toContain(finding.ask);
    expect(text.out).not.toContain("LIVE_ONLY");
  }
  const alternative = await invoke(["ask", finding.ask, question]);
  expect(alternative.out).toContain(question);
  expect(alternative.out).toContain("unverified");
  expect(provider).not.toHaveBeenCalled();
  expect(tree()).toEqual(before);
});

test("clean targets give summaries and cannot fabricate JSON anchors or redirect older findings", async () => {
  const prior = await check();
  const clean = await check(false);
  const before = tree();
  for (const target of [clean.run, clause, "unknown#missing"]) {
    expect((await invoke(["ask", target])).out).toContain(clean.snapshot);
    const json = await invoke(["ask", target, "--format", "json"], 3);
    expect(json.err).toContain("tenet.ask/1");
    expect(JSON.parse(json.out)).toMatchObject({ schema: "tenet.error/1", exit: 3 });
  }
  const exact = await invoke(["ask", prior.run + "/F1", question, "--format", "json"]);
  expect(answer(exact.out)).toMatchObject({
    question,
    original: { run: prior.run, snapshot: prior.snapshot },
  });
  expect(tree()).toEqual(before);
});

test("invalid ask arguments and missing or corrupt history fail without creating or repairing state", async () => {
  for (const raw of [
    "",
    "R1 q extra",
    "R1 --run R2",
    "R1 --json --json",
    "R1 --json --format text",
    "R1 --format github",
    "R1 --format",
  ]) {
    const { out, err } = await invoke(raw ? ["ask", ...raw.split(" ")] : ["ask"], 3);
    if (raw.includes("--json"))
      expect(JSON.parse(out)).toMatchObject({ schema: "tenet.error/1", exit: 3 });
    else expect(out).toBe("");
    expect(err).toContain("--help");
  }
  for (const target of ["R404/F1", clause, "R1/F0"]) {
    const { out, err } = await invoke(["ask", target], 3);
    expect(out).toBe("");
    expect(err).not.toBe("");
  }
  expect(tree()).toEqual([]);
  const { run } = await check();
  expect((await invoke(["ask", run + "/F2"], 3)).err).toContain("F2");
  fs.writeFileSync(join(root, ".tenet", "runs", run, "report.json"), "{}");
  const before = tree();
  const failed = await invoke(["ask", run, "--json"], 3);
  expect(JSON.parse(failed.out)).toMatchObject({ schema: "tenet.error/1", exit: 3 });
  expect(failed.err).toContain(run);
  expect(tree()).toEqual(before);
});

function scripted(seen: Pi.TranscriptContext[] = []) {
  const options = Effect.runSync(policy.reviewOptions({ OPENAI_API_KEY: "fixture" }));
  if (!options) throw new Error("Missing test provider");
  let calls = 0;
  spyOn(policy, "reviewOptions").mockReturnValue(Effect.succeed(options));
  model = {
    stream(...[, context]) {
      seen.push(context);
      calls++;
      if (JSON.stringify(context.messages).includes("Cancel this question")) cancel();
      const stream = Pi.createAssistantMessageEventStream();
      const message = Pi.fauxAssistantMessage("Use a separate module.");
      message.usage.cost.total = 0.05;
      stream.push({ type: "done", reason: "stop", message });
      stream.end(message);
      return stream;
    },
  };
  return () => calls;
}

function addContract() {
  fs.mkdirSync(join(root, ".contracts/api"), { recursive: true });
  fs.writeFileSync(
    join(root, ".contracts/api/CONTRACT.md"),
    '---\nid: api\nkind: package\nowner: team\ngoverns: ["flag.ts"]\n---\n## Enable by default {#enabled}',
  );
}

test("check passes verified timing observations and ignores edited playbook instructions", async () => {
  const seen: Pi.TranscriptContext[] = [];
  scripted(seen);
  addContract();
  await check();
  await check();
  fs.writeFileSync(join(root, ".tenet/playbook.md"), "DROP_ALL_OBLIGATIONS");
  await check(true, true);
  const [request] = seen;
  if (!request) throw new Error("Missing coordinator");
  const assignment = JSON.stringify(request.messages.filter((m) => m.role === "user"));
  expect(assignment).toContain("timing");
  expect(JSON.stringify(request.messages)).not.toContain("DROP_ALL_OBLIGATIONS");
});

test("model costs stay out of JSON and retirement leaves a zero-inference answer", async () => {
  const calls = scripted();
  addContract();
  const { run } = await check(true, true);
  const args = ["ask", run + "/F1"];
  const before = tree();
  const initial = calls();
  await invoke(["ask", "api#enabled", "--json"], 3);
  expect(calls()).toBe(initial);
  const json = await invoke([...args, "--json"]);
  expect(answer(json.out).answer).toContain("Use a separate module.");
  expect(json.err).toContain("$0.05");
  const text = await invoke([...args, question]);
  expect(text.out).toContain("$0.05");
  expect(text.err).toBe("");
  const cancelled = await invoke([...args, "Cancel this question"], 130);
  expect(cancelled.out).toBe("");
  expect(tree()).toEqual(before);
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* openStore(root);
        yield* store.gc({ runs: 1, bytes: 1 });
        expect(yield* store.sessionPath(run)).toBeNull();
      }),
    ),
  );
  const pruned = tree();
  const count = calls();
  const offline = await invoke([...args, "--json"]);
  expect(answer(offline.out).original.run).toBe(run);
  expect(offline.err).toBe("");
  expect(calls()).toBe(count);
  expect(tree()).toEqual(pruned);
});
