import { test, expect } from "bun:test";
import { Effect, Schema } from "effect";
import Ajv from "ajv/dist/2020.js";
import { join } from "node:path";
import { fixture, check, policy, policyPath } from "./driver.ts";
import * as C from "../../src/check/index.ts";
import { openPreview, placement } from "../../src/contracts/index.ts";
import { planSync, standards } from "../../src/tools/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";

function normalize(key: string, value: unknown) {
  if (key === "pattern" && typeof value === "string" && value.startsWith("^b3:"))
    return "^b3:[0-9a-f]{64}$";
  if (key === "format" && value === "uuid") return undefined;
  return arrayForm(value);
}
function arrayForm(value: unknown) {
  if (
    value &&
    typeof value === "object" &&
    "prefixItems" in value &&
    Array.isArray(value.prefixItems) &&
    value.prefixItems.length === 1 &&
    "items" in value &&
    JSON.stringify(value.prefixItems[0]) === JSON.stringify(value.items)
  )
    Reflect.deleteProperty(value, "prefixItems");
  return value;
}
async function roundtrip<A>(name: string, s: Schema.Codec<A, A>, example: A) {
  const { schema, definitions } = Schema.toJsonSchemaDocument(s, { onExcessProperty: "error" });
  const generated =
    JSON.stringify(
      { $schema: "https://json-schema.org/draft/2020-12/schema", ...schema, $defs: definitions },
      normalize,
      2,
    ) + "\n";
  expect(
    await Bun.file(join(import.meta.dir, "../../schemas/" + name + ".schema.json")).json(),
  ).toEqual(JSON.parse(generated));
  const validate = new Ajv({ strict: true }).compile(JSON.parse(generated));
  const wire = Schema.encodeSync(s)(example);
  expect(validate(wire)).toBeTrue();
  expect(Schema.decodeUnknownSync(s)(JSON.parse(JSON.stringify(wire)))).toEqual(example);
  const extra = { ...wire, internal: "secret" };
  expect(validate(extra)).toBeFalse();
  expect(Schema.decodeUnknownOption(s, { onExcessProperty: "error" })(extra)._tag).toBe("None");
}
test("all five wire documents match Effect and reject extra fields", async () => {
  using repo = fixture();
  const result = await Effect.runPromise(check(repo.root, { calls: 0, red: true }));
  const snapshot = fingerprint("test");
  await roundtrip("check", C.CheckReport, result);
  await diagnostics(result);
  await roundtrip("error", C.ErrorReport, {
    schema: "tenet.error/1",
    code: "policy",
    message: "bad policy",
    exit: 3,
  });
  await ask(snapshot);
  for (const pack of ["universal@2", "universal@3"])
    await placementReports(repo.root, snapshot, pack);
});

async function placementReports(
  root: string,
  snapshot: ReturnType<typeof fingerprint>,
  pack: string,
) {
  await Bun.write(
    join(root, "tenet.toml"),
    `version=1\n[pack]\nuse=["${pack}"]\n[policy]\nprofile="strict"`,
  );
  await Bun.write(
    join(root, policyPath),
    policy.replace('governs: ["src/mail.ts"]', 'governs: ["src/**"]\nexample: src/mail.ts'),
  );
  const { guide, plan } = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const view = yield* openPreview(root, standards);
        return {
          guide: yield* placement(view, "src/NewThing.ts", []),
          plan: yield* planSync(view),
        };
      }),
    ),
  );
  expect(guide.exampleWithheld).toMatchObject([{ contract: "mail", path: "src/mail.ts" }]);
  await roundtrip("status", C.StatusReport, {
    schema: "tenet.status/3",
    snapshot,
    latest: null,
    fresh: false,
    health: plan.health,
    guide,
    standards: [pack],
    next: [],
    exit: 0,
  });
  await roundtrip("sync", C.SyncReport, {
    ...plan,
    schema: "tenet.sync/3",
    dryRun: true,
    outcome: "preview",
    exit: 0,
  });
}
test("cancellation, operational failure, violation and gap precedence", () => {
  expect([
    C.exitCode("cancelled", true, false),
    C.exitCode("failed", true, false),
    C.exitCode("deadline", true, false),
    C.exitCode("budget", false, false),
    C.exitCode("finished", false, true),
  ]).toEqual([130, 3, 1, 2, 0]);
});

async function ask(snapshot: ReturnType<typeof fingerprint>) {
  await roundtrip("ask", C.AskReport, {
    schema: "tenet.ask/2",
    run: "R1",
    snapshot,
    target: "R1/F1",
    question: null,
    verdict: 1,
    record: "mail",
    answer: null,
    missing: [],
    citations: [],
    usedModel: false,
    spend: C.emptySpend,
    exit: 0,
  });
}

async function diagnostics(report: C.CheckReport) {
  const storage = { elapsedMs: 9, archiveLoads: 1, decodes: 1, objects: 5, blake3Bytes: 512 };
  const diagnostics = {
    prePublication: { storage },
    phaseCount: 14,
    phaseDurationMs: 123,
    peakTasks: 2,
    reports: 0,
    compactions: 1,
    spills: 1,
    retrievals: 2,
    cacheReadTokens: 4,
    cacheWriteTokens: 9,
    partial: true,
  };
  await roundtrip("check", C.CheckReport, { ...report, diagnostics });
  const validate = new Ajv({ strict: true }).compile(
    await Bun.file(join(import.meta.dir, "../../schemas/check.schema.json")).json(),
  );
  const strict = Schema.decodeUnknownOption(C.CheckReport, { onExcessProperty: "error" });
  for (const extra of [
    { prePublication: { storage: { ...storage, blake3Bytes: -1 } } },
    { prePublication: { publication: { elapsedMs: 1 } } },
    { phaseCount: -1 },
    { peakTasks: Number.MAX_SAFE_INTEGER + 1 },
    { path: "private" },
  ]) {
    const malformed = { ...report, diagnostics: { ...diagnostics, ...extra } };
    expect(validate(malformed)).toBeFalse();
    expect(strict(malformed)._tag).toBe("None");
  }
}
