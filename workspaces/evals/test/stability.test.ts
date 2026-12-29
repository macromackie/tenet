import { basename, join } from "node:path";
import { expect, test } from "bun:test";
import { Trace } from "@tenet/cli/trace";
import { type Case, prepare, read } from "../src/cases.ts";
import { stability } from "../src/stability.ts";

const verdict = { cost: 1, answer: { cause: true, consequence: true, fix: true, why: "Same defect." } };
const issue = (contract: string, path: string, number: number) => ({
  issue: number,
  text: `${number}. Fix this`,
  locations: [{ contract, path }],
});

test("restoration and a different caller each inherit just the history through the fix", async () => {
  const name = "no-more-extensions";
  const known = read<Case>("cases", name);
  const histories = new Map<string, string[][]>();
  const mail = "src/mail/messages.ts";
  const id = known.breaks[0]!.contract;
  const result = await stability(
    name,
    known,
    undefined,
    async (snapshot, folder) => {
      const saved = Bun.file(join(folder, "history.json"));
      const history = (await saved.exists()) ? ((await saved.json()) as string[]) : [];
      const seen = histories.get(snapshot.tree) ?? [];
      seen.push(history);
      histories.set(snapshot.tree, seen);
      await Bun.write(saved, JSON.stringify([...history, snapshot.tree]));
      const reused = history.includes(snapshot.tree);
      const miss = basename(folder) === "2";
      const text = snapshot.read(mail)!;
      const regression = text.includes("Extend your loan online");
      const clear = text.includes("bring it back to the desk") && !regression;
      const path = regression || text.includes("move your return date online") ? mail : "src/loans/write.ts";
      const visible = clear || miss ? [] : [issue(id, path, 7)];
      if (
        !clear &&
        snapshot.read("README.md")?.startsWith("# Toolshed at Harbour Tool Library") &&
        path !== mail
      )
        visible.unshift(issue("other", "README.md", 3));
      const contracts = [{ id, reused }];
      if (!history.length || (reused && history.at(-1) !== snapshot.tree)) {
        const trace = new Trace(folder, { branch: "change", tree: snapshot.tree, files: 1, contracts });
        const agent = trace.agent({ role: reused ? "check" : "review", model: "test", effort: "low" });
        trace.call(agent, 1, false).done({});
        trace.end({ contracts, open: visible.length, unfinished: 0 });
      }
      return {
        seconds: 2,
        cost: 1,
        status: visible.length ? 1 : 0,
        contracts,
        unfinished: [],
        visible,
      };
    },
    async (_, text) =>
      text.startsWith("3.")
        ? { cost: 1, answer: { ...verdict.answer, cause: false, why: "Different defect." } }
        : verdict,
  );
  const draft = result.unchanged.tree;
  const fixedHistory = [draft, draft, result.unrelated.tree, result.partial.tree, result.fixed.tree];
  expect(histories.get(draft)).toEqual([[], [], [], [], [], [draft]]);
  expect(result.unchanged.calls).toEqual({});
  expect(result.restored.tree).toBe(result.unrelated.tree);
  expect(histories.get(result.restored.tree)).toEqual([[draft, draft], fixedHistory]);
  expect(fixedHistory).not.toContain(result.warm.tree);
  expect(result.warm.tree).toBe(result.cold.tree);
  expect(histories.get(result.cold.tree)).toEqual([fixedHistory, []]);
  expect(result.restored).toMatchObject({ reviewersReused: true, calls: { check: 1 }, caught: true });
  expect(result.warm.calls).toEqual({});
  using cold = prepare({ name, known, variant: "incomplete" });
  expect(result.partial.expected).toEqual(cold.expected);
  expect(result.warm.expected[0]?.because).toBe(known.regression!.because);
  expect(result).toMatchObject({
    caught: 4,
    lost: [],
    retained: true,
    clear: true,
    secondsToClear: 10,
    pair: "both",
    unmatched: 2,
    incomplete: 0,
    cost: 16,
  });
});

test("an old number and a scripted pass cannot rescue lost advice or an ungraded regression", async () => {
  const name = "first-overdue-day";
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
      const readme = snapshot.read("README.md")!;
      const partial = readme.includes("After a free first day");
      const regression = snapshot.read("src/mail/messages.ts")!.includes("The first late day is free");
      const changedNumber = repeated && !readme.startsWith("# Toolshed at Harbour Tool Library");
      const visible = [issue(id, "src/loans/late-fees.ts", changedNumber ? 8 : 7)];
      if (partial) visible[0]!.text = "7. Different fault";
      if (regression && repeated) visible[0]!.text = "7. Try again";
      if (readme.includes("Each day late costs") && !regression) visible.length = 0;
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
    true,
  );
  expect(result).toMatchObject({
    unchanged: { issues: [8] },
    retained: false,
    lost: ["partial"],
    staleCandidates: [{ step: "partial", issue: 7 }],
    fixed: { status: 0 },
    clear: null,
    secondsToClear: null,
    warm: { outcome: "ungraded", caught: null },
    cold: { caught: true },
    pair: "incomplete",
    unmatched: 1,
    incomplete: 1,
  });
  expect(JSON.stringify(result)).not.toContain("Sensitive provider details");
});
