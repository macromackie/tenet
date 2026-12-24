import { expect, test } from "bun:test";
import { join } from "node:path";
import { freeze } from "@tenet/cli/git";
import { apply, names, prepare, read, trials, type Case } from "../src/cases.ts";
import { probes, verify } from "../src/probes.ts";
import { assignment } from "../src/repair.ts";

for (const name of names("cases")) {
  const known = read<Case>("cases", name);
  if (!known.incomplete && !probes[name]) continue;
  test(`${name} has one clean variant and three that still break the rule`, async () => {
    for (const trial of trials(name, known, true)) {
      using fixture = prepare(trial);
      const clean = trial.variant === "fixed";
      expect(fixture.expected).toHaveLength(clean ? 0 : 1);
      const probe = probes[name];
      if (!probe) continue;
      const source = await Bun.file(join(fixture.root, probe.path)).text();
      expect(await verify(probe, source)).toEqual({ fixed: clean, preserved: true });
    }
  });
}

test("the editor gets the change and contracts without the answer key", () => {
  const name = "delete-cancelled-bookings";
  const known = read<Case>("cases", name);
  using fixture = prepare({ name, known, variant: "incomplete" });
  using snapshot = freeze(fixture.root);
  const input = assignment(snapshot, name);
  expect(Object.keys(input).sort()).toEqual(["files", "path", "task"]);
  expect(input.files[".contracts/a-grant-ends-with-its-subject.md"]).toBeDefined();
  expect(input.files[input.path]).toContain("await endPasses");
  expect(JSON.stringify(input)).not.toContain(known.incomplete!.because);
});

test("removing the option by dropping the feature fails", async () => {
  const candidate = `export async function listBranches(){return "select * from branches order by name"}`;
  expect(await verify(probes["branch-order"]!, candidate)).toEqual({ fixed: true, preserved: false });
});

test("a missing mock reports the module that prevented verification", async () => {
  const source = 'import {db} from "./missing.ts"; export function listBranches(){ return db.query() }';
  await expect(verify(probes["branch-order"]!, source)).rejects.toThrow("missing.ts");
});

test("edits apply in order and must identify exactly one place", () => {
  expect(
    apply(
      "a",
      [
        { replace: "a", with: "b" },
        { replace: "b", with: "$&" },
      ],
      "file",
    ),
  ).toBe("$&");
  for (const replace of ["x", "", "a"]) {
    expect(() => apply("aa", [{ replace, with: "b" }], "file")).toThrow();
  }
});

test("the bad example can get the wrong day from SQL or JavaScript", async () => {
  const probe = probes["example-that-is-fine"]!;
  const source = `Use today() from src/dates.ts.
## Bad
    await db.query("select id from loans where due_on < CURRENT_DATE");
## Good
    const day=today();`;
  for (const day of ["CURRENT_DATE", "now()::date"]) {
    expect(await verify(probe, source.replace("CURRENT_DATE", day))).toEqual({
      fixed: true,
      preserved: true,
    });
  }
  expect(await verify(probe, source.replace("today();", "new Date();"))).toEqual({
    fixed: true,
    preserved: false,
  });
});
