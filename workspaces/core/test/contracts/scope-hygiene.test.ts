import { expect } from "bun:test";
import { Effect } from "effect";
import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { commit } from "../tools/declared.ts";
import { config, fixture, scenario, write } from "../tools/probe.ts";

function document(id: string, governs: string[]) {
  return [
    "---",
    "id: " + id,
    "kind: machine",
    "owner: team",
    "governs: " + JSON.stringify(governs),
    "---",
    "## Verify {#verify}",
    "Verify coverage.",
  ].join("\n");
}

scenario(
  "direct pressure includes uncovered production and distinguishes equivalent scopes",
  function* () {
    const local = document("local", ["!src/skip.ts", "src/**", "src/a.ts"]);
    const global = document("global", ["app/src/a.ts"]);
    const root = yield* fixture({
      "tenet.toml": config("typescript@2"),
      ".contracts/global/CONTRACT.md": global,
      "app/.contracts/local/CONTRACT.md": local,
      "app/.contracts/empty/CONTRACT.md": document("empty", ["docs/**", "!unused/**"]),
      "app/src/a.ts": "export {}",
      "app/src/skip.ts": "export {}",
      "app/test/a.ts": "export {}",
      "app/gen.ts": "// @generated\nexport {}",
    });
    const view = yield* C.openPreview(root, standards);
    const { pressure, empty_scopes, unmatched_includes, ineffective_exclusions } =
      yield* C.health(view);
    expect(empty_scopes).toEqual(["empty"]);
    expect(unmatched_includes.map((m) => m.glob)).toEqual(["docs/**"]);
    expect(ineffective_exclusions.map((m) => m.glob)).toEqual(["!unused/**"]);
    const words = (global + "\n" + local).split(/\s+/u).length;
    expect(pressure).toMatchObject({
      contractsPerFile: { files: 2, median: 1, p95: 2, max: 2 },
      wordsPerFile: { files: 2, median: words / 2, p95: words, max: words },
      uncovered: 1,
      identicalScopes: [{ contracts: ["global", "local"], files: 1, samePatterns: false }],
    });
  },
);

scenario(
  "pressure distinguishes missing commands, dynamic registries and changed checker imports",
  function* () {
    const path = ".contracts/app/CONTRACT.md";
    const contract = document("app", ["src/**"]).replace(
      "owner: team",
      "owner: team\nchecks: {verify: 'bun checks/run.ts'}",
    );
    const root = yield* fixture({
      [path]:
        contract +
        "\nEnforced by `mise run lint`.\nast-grep `bindings` detects drift.\nPreviously checked by `npm run old`.",
      "checks/run.ts": "import { run } from './helper'; run()",
      "checks/helper.ts": "export function run() {}",
      "checks/registry.ts": "export const registry={rules:discover()}",
    });
    commit(root);
    write(root, "checks/helper.ts", "export function run() { return false }");
    const { head } = yield* C.openProject({ root, base: null }, []);
    const { pressure } = yield* C.health(head);
    expect(pressure.bindings).toEqual([
      { contract: "app", line: 8, target: "bun checks/run.ts", reason: "changed" },
      { contract: "app", line: 10, target: "mise run lint", reason: "missing" },
      { contract: "app", line: 11, target: "bindings", reason: "unresolved" },
    ]);
    write(root, path, contract.replace("checks/run.ts", "checks/missing.ts"));
    expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(C.ContractValidationError);
  },
);
