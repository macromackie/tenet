import { expect } from "bun:test";
import { Effect } from "effect";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { effectTest, fixture, write, commit } from "../fixture.ts";
import { config, inventory, open, receiptFor } from "./probe.ts";

function missing(path: string, specifier: string) {
  return `${path}(1,1): error TS2307: Cannot find module '${specifier}' or its corresponding type declarations.`;
}

function compiler(...messages: string[]) {
  return `#!/bin/sh
if [ "$1" = "--version" ]; then echo 1; exit 0; fi
printf "%s\\n" "${messages.join('" "')}"
exit 2
`;
}

const run = Effect.fnUntraced(function* (root: string) {
  const probes = yield* open(yield* inventory(root), SandboxLive);
  return yield* receiptFor(probes, "tsc");
});

effectTest(
  "missing generated inputs group importers without losing comparison or compiler evidence",
  function* () {
    const generated = "apps/web/src/routeTree.gen.ts";
    const root = yield* fixture({
      "tenet.toml": config("typescript@1") + `[roles]\ngenerated=["${generated}"]`,
      ".gitignore": "node_modules/\n*.gen.ts\n",
      "tsconfig.json": "{}",
      "apps/web/src/router.tsx": 'import "./routeTree.gen"',
      "apps/web/src/nested/app.ts": 'import "../routeTree.gen.js"',
      "other.ts": 'import "./routeTree.gen"',
      "node_modules/.bin/tsc": compiler(
        missing("apps/web/src/router.tsx", "./routeTree.gen"),
        missing("apps/web/src/nested/app.ts", "../routeTree.gen.js"),
        missing("other.ts", "./routeTree.gen"),
        "other.ts(1,1): error TS2322: Type mismatch",
      ),
    });
    commit(root);
    write(root, "other.ts", 'import "./routeTree.gen"; export const n = true;');
    const r = yield* run(root);
    expect(r.result, JSON.stringify(r.gaps)).toBe("fail");
    expect(r.disposition).toBe("missing-prerequisite");
    expect(r.gaps).toHaveLength(1);
    expect(r.gaps[0]).toContain(generated);
    expect(r.diagnostics.filter((d) => d.guidance === r.gaps[0])).toHaveLength(2);
    expect(r.comparisons).toEqual(["equivalent", "equivalent", "absent", "absent"]);
    expect(r.diagnostics.at(-1)?.observed).toBe("Type mismatch");
    write(root, generated, "export {}");
    expect((yield* run(root)).gaps).toEqual([]);
  },
);

effectTest(
  "only absent declared dependencies get install guidance, including workspace subpaths",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("typescript@1"),
      ".gitignore": "node_modules/\n",
      "package.json": '{"workspaces":["apps/*","lib"]}',
      "tsconfig.json": "{}",
      "lib/package.json": '{"name":"@exo/google"}',
      "lib/index.ts": "export {}",
      "apps/cli/package.json": '{"dependencies":{"@exo/google":"workspace:*","parse5":"1"}}',
      "apps/cli/a.ts": 'import "@exo/google"; import "unknown"; import "parse5/missing";',
      "apps/cli/b.ts": 'import "@exo/google/api";',
      "node_modules/parse5/package.json": '{"name":"parse5"}',
      "node_modules/.bin/tsc": compiler(
        missing("apps/cli/a.ts", "@exo/google"),
        missing("apps/cli/b.ts", "@exo/google/api"),
        missing("apps/cli/a.ts", "unknown"),
        missing("apps/cli/a.ts", "parse5/missing"),
      ),
    });
    const r = yield* run(root);
    expect(r.result, JSON.stringify(r.gaps)).toBe("fail");
    expect(r.gaps).toHaveLength(1);
    expect(r.gaps[0]).toMatch(/@exo\/google.*apps\/cli\/package.json.*install/iu);
    expect(r.diagnostics.filter((d) => d.guidance === r.gaps[0])).toHaveLength(2);
    write(root, "apps/cli/node_modules/@exo/google/package.json", '{"name":"@exo/google"}');
    const installed = yield* run(root);
    expect(installed.gaps).toEqual([]);
    expect(installed.diagnostics).toHaveLength(4);
  },
);
