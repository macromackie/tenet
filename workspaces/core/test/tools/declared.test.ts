import { receiptFor, inventory, config, open, target, output, fake } from "./probe.ts";
import { committed, effectTest, write } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { check as verify } from "../check/driver.ts";

const contract =
  '---\nid: api\nkind: function\nowner: team\ngoverns: ["src/**"]\nchecks: {guard: [node, check.mjs]}\n---\n## Check {#guard}\nReturn a result.\n';
const files = {
  "pkg/.contracts/api/CONTRACT.md": contract,
  "pkg/src/a.ts": "export const a=1",
  "pkg/check.mjs": 'import {ok} from "./helper.mjs";console.log(JSON.stringify({ok}))',
  "pkg/helper.mjs": "export const ok=true",
};
effectTest(
  "base checker uses policy-side imported helper against both code sides and denies proposed replacement",
  function* () {
    const root = yield* committed(files);
    write(root, "pkg/helper.mjs", "export const ok=false");
    write(root, "pkg/src/a.ts", "export const a=2");
    const input = yield* inventory(root);
    const p = yield* open(input, SandboxLive);
    const witnessed: string[] = [];
    for (const claim of input.plan.claims.filter((c) => c.binding.kind === "declared")) {
      const consumer = p.menu.consumers.find((t) => t.claim === claim.id);
      if (!consumer) throw new Error("missing consumer");
      const { receipt } = yield* p.await(consumer.target);
      const approved = claim.cell.startsWith("base/");
      expect(receipt.result, JSON.stringify(receipt.gaps)).toBe(approved ? "pass" : "gap");
      witnessed.push(claim.cell);
    }
    expect(witnessed).toContain("base/head");
    expect(witnessed).toContain("base/base");
    expect(witnessed).toContain("head/head");
  },
);
effectTest(
  "declared protocol rejects forged attestations and verifies defect location against frozen source",
  function* () {
    const root = yield* committed(files);
    const input = yield* inventory(root);
    const defect = {
      path: "pkg/src/a.ts",
      line: 1,
      column: 1,
      code: "bad",
      anchor: "a",
      observed: "a",
      expected: "b",
      consequence: "incorrect",
      guidance: "change a",
    };
    const check = Effect.fnUntraced(function* (value: unknown, code = 0) {
      const p = yield* open(
        input,
        fake(() => Effect.succeed(output(JSON.stringify(value), code))),
      );
      return (yield* receiptFor(p, "declared")).result;
    });
    expect(yield* check({ ok: true })).toBe("pass");
    expect(yield* check({ ok: true, receipt: "forged" })).toBe("gap");
    expect(yield* check({ ok: true }, 1)).toBe("gap");
    expect(yield* check({ ok: false, defects: [] })).toBe("gap");
    expect(yield* check({ ok: false, defects: [{ ...defect, line: 5 }] }, 1)).toBe("gap");
    expect(yield* check({ ok: false, defects: [defect] }, 1)).toBe("fail");
  },
);
effectTest("package scripts and shell commands never acquire execution permission", function* () {
  for (const command of ["bun, run, check.mjs", "sh, check.mjs"]) {
    const root = yield* committed({
      ...files,
      "pkg/.contracts/api/CONTRACT.md": contract.replace("node, check.mjs", command),
    });
    let calls = 0;
    const p = yield* open(
      yield* inventory(root),
      fake(() => {
        calls++;
        return Effect.succeed(output('{"ok":true}'));
      }),
    );
    expect((yield* receiptFor(p, "declared")).result).toBe("gap");
    expect(calls).toBe(0);
  }
});
const hazard =
  config("universal@1") +
  `
[[hazard]]
id="raw"
path="unsafe/raw.ts"
entry="api.ts"
rule="eval"
owner="core"
reason="Legacy"
removal="Replace"
[hazard.tests]
containment=["node","test.mjs"]
failure=["node","test.mjs"]
`;
effectTest(
  "shared hazard checks attest both full role identities and retain missing coverage",
  function* () {
    const root = yield* committed({
      "tenet.toml": hazard,
      "unsafe/raw.ts": "// ⚠ HAZARD\nexport function raw(code:string){ return eval(code) }",
      "api.ts": 'import {raw} from "./unsafe/raw";export function use(){return raw("1")}',
      "test.mjs": "export {}",
    });
    const input = yield* inventory(root);
    const check = Effect.fnUntraced(function* (tests: string[]) {
      let count = 0;
      const p = yield* open(
        input,
        fake(() => {
          count++;
          return Effect.succeed(output(JSON.stringify({ ok: true, tests })));
        }),
      );
      const parent = yield* p.await(target(p, "universal@1#hazard-containment"));
      const child = yield* p.await(target(p, "declared"));
      expect(count).toBe(1);
      return { parent: parent.receipt, child: child.receipt };
    });
    const partial = yield* check(["raw/containment"]);
    expect(partial.child.covered).toEqual(["raw/containment"]);
    expect(partial.parent.result).toBe("gap");
    const full = yield* check(["raw/containment", "raw/failure"]);
    expect(full.parent.result, JSON.stringify(full.parent)).toBe("pass");
    expect((yield* check(["raw/containment", "raw/containment"])).child.result).toBe("gap");
  },
);

effectTest(
  "a comparable declared defect is debt, a missing baseline does not excuse the same blocker",
  function* () {
    const root = yield* committed(files);
    write(root, "pkg/src/a.ts", "\n" + files["pkg/src/a.ts"]);
    const defect = {
      path: "pkg/src/a.ts",
      column: 1,
      anchor: "a",
      code: "bad",
      observed: "a",
      expected: "b",
      consequence: "incorrect",
      guidance: "change a",
    };
    for (const broken of [false, true]) {
      let n = 0;
      const sandbox = fake(() => {
        const line = 2 - n++;
        const raw =
          broken && line === 1
            ? "invalid"
            : JSON.stringify({ ok: false, defects: [{ ...defect, line }] });
        return Effect.succeed(output(raw, 1));
      });
      const report = yield* verify(root, {
        sandbox,
        scope: "changed",
        calls: 0,
        authorized: false,
        fresh: true,
      });
      expect(n).toBe(2);
      expect(report.exit, JSON.stringify(report.gaps)).toBe(broken ? 1 : 2);
      expect(report.findings).toMatchObject([
        { blocking: broken, status: broken ? "unknown" : "existing" },
      ]);
      expect(report.verification).toMatchObject({
        deterministicComplete: !broken,
        semanticComplete: false,
      });
    }
  },
);
