import { receiptFor, config, fake, inventory, memory, open, output, target } from "./probe.ts";
import { write, fixture, effectTest, committed } from "../fixture.ts";
import { plan } from "../../src/contracts/index.ts";

import { bytes } from "../../src/check/index.ts";
import { fingerprint, hashBytes, jsonBytes } from "../../src/snapshot/index.ts";
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { MissingToolError } from "../../src/sandbox/index.ts";

test("receipt and archive bytes agree on nested keys while fingerprints sort lexically", () => {
  const escaped = '\n"\\';
  const value = { z: [{ "10": "雪", "2": escaped, a: "🌱" }], a: true };
  expect(jsonBytes(value)).toEqual(bytes(value));
  const lexical = `{"a":true,"z":[{"10":"雪","2":${JSON.stringify(escaped)},"a":"🌱"}]}`;
  expect(fingerprint(value)).toBe(hashBytes(new TextEncoder().encode(lexical)));
  expect(hashBytes(jsonBytes(value))).not.toBe(fingerprint(value));
});

const files = {
  "tenet.toml": config("universal@1", "typescript@1"),
  "tsconfig.json": '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
  ".contracts/api/CONTRACT.md": [
    "---",
    "id: api",
    "kind: function",
    "owner: team",
    'governs: ["a.ts"]',
    "example: {path: a.ts, export: run, shape: function}",
    "---",
    "## Export {#run}",
    "Export a function.",
  ].join("\n"),
  "a.ts": "export function run(){return 1}",
};

effectTest(
  "canonical coverage binds the consumed receipt even when the compiler target is unchanged",
  function* () {
    const cache = memory();
    const input = yield* inventory(yield* fixture(files));
    const run = Effect.fnUntraced(function* () {
      const sandbox = fake(({ argv }) => {
        if (argv[0] === "oxlint")
          return Effect.succeed(output('{"diagnostics":[],"number_of_files":1}'));
        return Effect.succeed(output());
      });
      const probes = yield* open(input, sandbox, cache.store);
      const example = target(probes, "universal@1#canonical-examples");
      const compiler = target(probes, "tsc");
      const result = yield* probes.await(example);
      return { compiler, example, result };
    });
    const cold = yield* run();
    expect(cold.result.receipt.covered).toEqual(["api"]);
    expect((yield* run()).result.hit).toBeTrue();
    // Substitute an independently valid, failing compiler outcome for the same target.
    const broken = fake(() => Effect.succeed(output("a.ts(1,1): error TS1234: broken", 2)));
    const fresh = yield* open(input, broken, cache.store, true);
    const failure = yield* fresh.await(cold.compiler);
    expect(failure.receipt.result).toBe("fail");
    const next = yield* run();
    expect(next.example).toBe(cold.example);
    expect(next.result.hit).toBeFalse();
    expect(next.result.receipt.inputs).not.toEqual(cold.result.receipt.inputs);
    expect(next.result.receipt.covered).toEqual([]);
    expect(next.result.receipt.gaps.join()).toContain("broken");
  },
);

effectTest(
  "missing tools and malformed output cannot enter the reusable receipt index",
  function* () {
    const input = yield* inventory(yield* fixture(files));
    const cache = memory();
    const unavailable = fake(() =>
      Effect.fail(new MissingToolError({ message: "Missing compiler" })),
    );
    const malformed = fake(() => Effect.succeed(output("unparseable")));
    for (const [sandbox, expected] of [
      [unavailable, "missing-prerequisite"],
      [malformed, "invalid"],
    ] as const) {
      const p = yield* open(input, sandbox, cache.store);
      const compiler = target(p, "tsc");
      const { receipt } = yield* p.await(compiler);
      expect(receipt.disposition).toBe(expected);
      expect(cache.index.has(compiler)).toBeFalse();
    }
  },
);

effectTest("canonical examples must clear inherited signatures before certification", function* () {
  const old = "export function run(a,b){}";
  const root = yield* committed({
    "tenet.toml": config("universal@1", "typescript@2"),
    "tsconfig.json": files["tsconfig.json"],
    ".contracts/api/CONTRACT.md":
      '---\nid: api\nkind: function\nowner: team\ngoverns: ["src/**"]\nexample: {path: src/main.ts, export: run, shape: function}\n---\n## API {#shape}\nFollow this shape.',
    "src/main.ts": old,
  });
  const example = Effect.fnUntraced(function* () {
    const { project } = yield* inventory(root);
    const p = yield* open(
      { project, plan: yield* plan(project) },
      fake(({ argv }) =>
        Effect.succeed(
          output(argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : ""),
        ),
      ),
    );
    return yield* receiptFor(p, "universal@1#canonical-examples");
  });
  write(root, "src/main.ts", "\n" + old);
  const inherited = yield* example();
  expect(inherited.result).toBe("gap");
  expect(inherited.gaps.join()).toContain("typescript@2#named-arguments");
  write(root, "src/main.ts", "export function run({a,b}:Input){}");
  const clean = yield* example();
  expect(clean.result, JSON.stringify(clean.gaps)).toBe("pass");
});
