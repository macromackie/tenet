import { expect, test } from "bun:test";
import { freeze } from "../src/git.ts";
import { measure } from "../src/measure.ts";
import { Repository } from "./fixture.ts";

const body = (name: string) => `export function ${name}(orders) {
  const open = orders.filter((order) => order.state === "open" && order.total > 0);
  const total = open.reduce((sum, order) => sum + order.total, 0);
  return { count: open.length, total, average: total / open.length };
}
`;
const ordinary = Object.fromEntries(
  Array.from({ length: 12 }, (_each, at): [string, string] => [
    `src/list-${at}.ts`,
    `import { query } from "./db.ts";\n\nexport async function list${at}() {\n  return query("select * from list${at}");\n}\n`,
  ]),
);

function measured(repository: Repository) {
  using snapshot = freeze(repository.root);
  return measure(snapshot);
}

test("code repeated from another file is counted, and says where it came from", () => {
  using repository = new Repository({ "src/orders.ts": body("summarize") });
  repository.write({ "src/invoices.ts": body("summarizeInvoices") });
  const { copies, copied } = measured(repository);
  expect(copies[0]?.path).toBe("src/invoices.ts");
  expect(copies[0]?.of).toStartWith("src/orders.ts:");
  expect(copied).toBeGreaterThanOrEqual(4);
});

test("long tables of equal rows are counted in seconds", () => {
  using repository = new Repository(ordinary);
  const table = "  [0, 0, 0, 0],\n".repeat(4_000);
  repository.write({ "src/one.ts": table, "src/two.ts": table, "src/three.ts": table });
  expect(measured(repository).copied).toBe(12_000);
});

test("code like its neighbours surprises less than code that is not", () => {
  using usual = new Repository(ordinary);
  usual.write({
    "src/list-20.ts": `import { query } from "./db.ts";\n\nexport async function list20() {\n  return query("select * from list20");\n}\n`,
  });
  using odd = new Repository(ordinary);
  odd.write({
    "src/list-20.ts": `class Lister20 {\n  #cache = new WeakMap();\n  get [Symbol.toStringTag]() { return [...this.#cache ?? []].at(-1); }\n}\n`,
  });
  expect(measured(usual).perplexity).toBeLessThan(measured(odd).perplexity!);
});

test("the first file of its kind has nothing to be compared with, so it does not make a change look strange", () => {
  using repository = new Repository(ordinary);
  repository.write({ "bin/start.sh": 'set -euo pipefail\nexec node "$1" --port "${PORT:?}"\n' });
  expect(measured(repository).perplexity).toBeUndefined();
});

test("a name that a change stops using is shown with the lines that still have it", () => {
  using repository = new Repository({
    "src/read.ts": "export const plan = (user) => user.legacy_plan;\n",
    "src/write.ts": "export const save = (user) => ({ id: user.id, legacy_plan: user.plan });\n",
  });
  repository.write({ "src/read.ts": "export const plan = (user) => user.plan;\n" });
  expect(measured(repository).leftovers).toEqual([
    {
      paths: ["src/read.ts"],
      what: "legacy_plan",
      lines: [
        {
          path: "src/write.ts",
          line: 1,
          code: "export const save = (user) => ({ id: user.id, legacy_plan: user.plan });",
        },
      ],
    },
  ]);
});
