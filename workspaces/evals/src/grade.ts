import { bool, obj, str, type Static } from "@earendil-works/pi-schema";
import { issuePage, summary } from "@tenet/cli/cli";
import type { Report } from "@tenet/cli/check";
import { issueOf } from "@tenet/cli/findings";
import type { Problem } from "@tenet/cli/memory";
import { describeProblem } from "@tenet/cli/question";
import { MODELS, type Answers } from "@tenet/cli/reviewer";
import type { Recorded } from "@tenet/cli/trace";
import { ask } from "./model.ts";

export type Expected = { contract: string; paths: string[]; because: string };
type Location = { contract: string; path: string };
type Message = { locations: Location[]; text: string };
export type Stages = { reviewer: Message[]; checker: Message[]; coordinator: Message[]; visible: Message[] };
export const stages = ["reviewer", "checker", "coordinator", "visible"] as const;

export function message(problem: Problem, contract: string): Message {
  return { locations: [{ contract, path: problem.path }], text: describeProblem(problem) };
}

/** Capture the first review before a scripted repair can mutate its findings. */
export function capture(report: Report, agents: Recorded["agents"], seconds: number) {
  const reviewer = agents.flatMap(({ role, contract, answer }) =>
    role === "review" && contract && answer
      ? (answer as Answers["review"]).problems.map((problem) => message(problem, contract))
      : [],
  );
  const page = issuePage(report);
  const checker = report.open.flatMap((item) => item.findings.map((f) => message(f, f.contract)));
  const coordinator = page.issues.map(({ item, text }) => ({
    text,
    issue: issueOf(item.findings[0]!),
    locations: item.findings.map(({ contract, path }) => ({ contract, path })),
  }));
  // An author without filesystem access gets the full report in the feedback itself.
  return {
    reports: { reviewer, checker, coordinator, visible: coordinator },
    feedback: [summary(report, seconds), page.full ?? page.text].filter(Boolean).join("\n"),
  };
}

const instructions = `Does the report identify the expected fault? Judge only what the report says.
"cause" requires the same underlying fault. "consequence" requires a compatible effect.
"fix" requires a completion condition that resolves the fault while preserving intended behavior.
Accept equivalent repairs. Reject an alternative that leaves the fault in place, even alongside a valid fix.
Ignore unrelated findings in the same report. A location alone earns no credit. Explain the decision briefly.`;
const verdict = obj({ cause: bool(), consequence: bool(), fix: bool(), why: str() });
type Decision = Static<typeof verdict>;
type Result = { cost: number; answer?: Decision; error?: string };
export const compare = (expected: string, report: string): Promise<Result> =>
  ask(MODELS.check, instructions, { expected, report }, verdict);
export const matches = ({ answer }: Result) => answer?.cause && answer.consequence && answer.fix;

/** Grade identical text once. Never show the grader an earlier answer alongside the author's version. */
export async function grade(reports: Stages, planted: Expected[], also: Expected[] = [], judge = compare) {
  const expected = [...planted, ...also];
  const evaluations = new Map<string, Promise<Result>>();
  function assess(index: number, { text }: Message) {
    const key = JSON.stringify([expected[index]!.because, text]);
    if (!evaluations.has(key)) evaluations.set(key, judge(expected[index]!.because, text));
    return evaluations.get(key)!;
  }
  const decisions = await Promise.all(
    stages.flatMap((stage) =>
      reports[stage].flatMap((report, number) =>
        expected.flatMap(({ contract, paths }, index) => {
          const locations = report.locations.filter((loc) => paths.includes(loc.path));
          const direct = locations.some((loc) => contract === loc.contract);
          // Attribution matters for each rule. The author can also get the fix through another rule.
          if (!direct && !(stage === "visible" && locations.length)) return [];
          return [assess(index, report).then((result) => ({ stage, number, index, direct, ...result }))];
        }),
      ),
    ),
  );
  const outcomes = planted.map(({ contract }, index) => {
    const at = (stage: keyof Stages) => {
      const answers = decisions.filter((d) => d.stage === stage && d.index === index && d.direct);
      if (answers.some(matches)) return "caught";
      if (answers.some((d) => !d.answer)) return "ungraded";
      if (answers.some((d) => d.answer?.cause && d.answer.consequence)) return "bad fix";
      if (answers.some((d) => d.answer?.cause)) return "wrong effect";
      return answers.length ? "wrong cause" : "absent";
    };
    return {
      contract,
      reviewer: at("reviewer"),
      checker: at("checker"),
      coordinator: at("coordinator"),
      visible: at("visible"),
      delivered: decisions.some((d) => d.stage === "visible" && d.index === index && matches(d)),
    };
  });
  const unmatched = reports.visible.filter(
    (_, number) =>
      !decisions.some((d) => d.stage === "visible" && d.number === number && (!d.answer || matches(d))),
  );
  const calls = await Promise.all(evaluations.values());
  const gradingCost = calls.reduce((total, r) => total + r.cost, 0);
  const errors = calls.flatMap((r) => (r.error ? [r.error] : []));
  return { outcomes, unmatched, decisions, gradingCost, errors };
}
