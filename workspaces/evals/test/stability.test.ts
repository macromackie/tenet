import { basename } from "node:path";
import { expect, test } from "bun:test";
import { type Case, prepare, read } from "../src/cases.ts";
import { stability } from "../src/stability.ts";

const verdict = { cost: 1, answer: { cause: true, consequence: true, fix: true, why: "Same defect." } };
const issue = (contract: string, path: string, number: number) => ({
  issue: number,
  text: `${number}. Fix this`,
  locations: [{ contract, path }],
});

test("five isolated readings, then one branch through the fix and a different caller", async () => {
  const name = "no-more-extensions";
  const known = read<Case>("cases", name);
  const folders: string[] = [];
  const emails = new Map<string, string>();
  const seen = new Set<string>();
  const mail = "src/mail/messages.ts";
  const id = known.breaks[0]!.contract;
  const result = await stability(
    name,
    known,
    undefined,
    async (snapshot, folder) => {
      const key = folder + snapshot.tree;
      const reused = seen.has(key);
      seen.add(key);
      const miss = basename(folder) === "2";
      folders.push(folder);
      const text = snapshot.read(mail)!;
      emails.set(snapshot.tree, text);
      const regression = text.includes("Extend your loan online");
      const clear = text.includes("bring it back to the desk") && !regression;
      const path = regression || text.includes("move your return date online") ? mail : "src/loans/write.ts";
      const visible = clear || miss ? [] : [issue(id, path, 7)];
      if (
        snapshot.read("README.md")?.startsWith("# Toolshed at Harbour Tool Library") &&
        text === emails.values().next().value
      )
        visible.unshift(issue("other", "README.md", 3));
      return {
        seconds: 2,
        cost: 1,
        status: visible.length ? 1 : 0,
        contracts: [{ id, reused }],
        unfinished: [],
        visible,
      };
    },
    async () => verdict,
  );
  expect(new Set(folders.slice(0, 5)).size).toBe(5);
  expect(new Set(folders.slice(4)).size).toBe(1);
  expect(new Set([...result.fresh, result.unchanged].map((s) => s.tree)).size).toBe(1);
  expect(result.unrelated.unmatched).toHaveLength(1);
  expect(result.unrelated.tree).not.toBe(result.unchanged.tree);
  expect(emails.get(result.partial.tree)).toContain("move your return date online");
  expect(emails.get(result.fixed.tree)).toContain("bring it back to the desk");
  expect(emails.get(result.regression.tree)).toContain("bring it back to the desk");
  using cold = prepare({ name, known, variant: "incomplete" });
  expect(result.partial.expected).toEqual(cold.expected);
  expect(result).toMatchObject({
    caught: 4,
    reused: true,
    lost: [],
    retained: true,
    clear: true,
    secondsToClear: 10,
    caughtAgain: true,
    unmatched: 1,
    incomplete: 0,
    cost: 13,
  });
});

test("an old issue number cannot stand in for the fault, and an ungraded regression is incomplete", async () => {
  const name = "move-late-fees";
  const known = read<Case>("cases", name);
  const id = known.breaks[0]!.contract;
  const seen = new Set<string>();
  const result = await stability(
    name,
    known,
    1,
    async (snapshot) => {
      const repeated = seen.has(snapshot.tree);
      seen.add(snapshot.tree);
      const unrelated =
        snapshot.read("README.md")?.startsWith("# Toolshed at Harbour Tool Library") &&
        !snapshot.paths.has("src/loans/late-fees.ts");
      const visible = snapshot.paths.has("src/queue/late-fees.ts")
        ? [issue(id, "src/queue/late-fees.ts", repeated && !unrelated ? 8 : 7)]
        : [];
      if (unrelated && visible.length && !repeated) visible[0]!.text = "7. Different fault";
      if (unrelated && visible.length && repeated) visible[0]!.text = "9. Try again";
      return {
        seconds: 1,
        cost: 0,
        status: visible.length ? 1 : 0,
        contracts: [{ id }],
        unfinished: [],
        visible,
      };
    },
    async (_, text) => {
      if (text.includes("Try again")) return { cost: 1, error: "Sensitive provider details" };
      return { cost: 1, answer: { ...verdict.answer, cause: !text.includes("Different") } };
    },
  );
  expect(result.unchanged.issues).toEqual([8]);
  expect(result.regression.tree).toBe(result.unrelated.tree);
  expect(result).toMatchObject({
    retained: false,
    lost: ["unrelated"],
    clear: true,
    secondsToClear: null,
    unmatched: 1,
    incomplete: 1,
  });
  expect(JSON.stringify(result)).not.toContain("Sensitive provider details");
});
