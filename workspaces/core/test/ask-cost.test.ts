import { Effect, Fiber, Exit as FxExit, Cause } from "effect";
import { afterEach, expect, mock, spyOn, test } from "bun:test";
import * as Pi from "@earendil-works/pi-ai";
import Ajv2020 from "ajv/dist/2020.js";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReviewProvider } from "../src/review/index.ts";
import { version } from "../package.json";
import schema from "../schemas/check.schema.json";
import { main } from "../src/cli/index.ts";
import * as policy from "../src/cli/review.ts";
import type { CheckReport } from "../src/evidence/index.ts";

const valid = new Ajv2020({ strict: true }).compile<CheckReport>(schema);
let root: string;

let cancel: () => void;
let model: ReviewProvider = {};
afterEach(() => {
  model = {};
  mock.restore();
  fs.rmSync(root, { recursive: true, force: true });
});

function tree() {
  const paths = fs.readdirSync(root, { recursive: true, encoding: "utf8" });
  return paths.sort().map((path) => {
    const file = join(root, path);
    return [path, fs.statSync(file).isFile() ? fs.readFileSync(file).toString("base64") : null];
  });
}

function reply(content: string | Pi.ToolCall[], usd: number) {
  const reason = typeof content === "string" ? "stop" : "toolUse";
  const message = Pi.fauxAssistantMessage(content, { stopReason: reason });
  message.usage.totalTokens = 1;
  message.usage.cost.total = usd;
  const stream = Pi.createAssistantMessageEventStream();
  stream.push({ type: "done", reason, message });
  stream.end(message);
  return stream;
}

async function invoke(args: string[]) {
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
  return { code, out, err };
}

async function publish() {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-ask-cost-"));
  fs.mkdirSync(join(root, ".contracts/api"), { recursive: true });
  fs.writeFileSync(
    join(root, ".contracts/api/CONTRACT.md"),
    '---\nid: api\nkind: package\nowner: team\ngoverns: ["flag.ts"]\n---\n## Enabled {#enabled}',
  );
  fs.writeFileSync(
    join(root, "tenet.toml"),
    'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"\n',
  );
  fs.writeFileSync(join(root, "flag.ts"), "export const flag = true;\n" + "// line\n".repeat(301));
  const { code, out, err } = await invoke(["check", "--all", "--json"]);
  expect(code, err).toBe(1);
  const report: unknown = JSON.parse(out);
  if (!valid(report)) throw new Error(JSON.stringify(valid.errors));
  expect(report.cost_usd).toBe(0.5);
  const [finding] = report.findings;
  if (!finding) throw new Error("Expected a file ceiling violation");
  return finding.ask;
}

for (const format of ["json", "text"]) {
  test(`cancelled ${format} answer reports only settled follow-up charges and preserves history`, async () => {
    const options = Effect.runSync(policy.reviewOptions({ OPENAI_API_KEY: "fixture" }));
    if (!options) throw new Error("Expected test provider");
    let followUps = 0;
    spyOn(policy, "reviewOptions").mockReturnValue(Effect.succeed(options));
    model = {
      stream(...[, context]) {
        if (Pi.getCurrentSystemPrompt(context.messages).includes("Coordinate semantic"))
          return reply("Review complete", 0.5);
        if (++followUps === 1) return reply([Pi.fauxToolCall("checklist", {})], 0.02);
        cancel();
        return reply("Discard this answer", 0.03);
      },
    };
    const target = await publish();
    const before = tree();
    const args = ["ask", target, "Can I split this file?", "--format", format];
    const { code, out, err } = await invoke(args);
    expect(followUps).toBe(2);
    expect(code).toBe(130);
    expect(out).toBe("");
    expect(err.match(/\$[\d.]+/gu)).toEqual(["$0.05"]);
    expect(tree()).toEqual(before);
  });
}
