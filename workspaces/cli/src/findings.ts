import type { Contract } from "./contracts.ts";
import type { Finding, Memory, Problem, Quote } from "./memory.ts";
import type { Answers } from "./reviewer.ts";
import type { ReviewPlan } from "./plan.ts";
import { digest } from "./question.ts";
import type { Verdict } from "./review.ts";

export function record(
  memory: Memory,
  contract: Contract,
  problem: Problem,
  verdict: Verdict | undefined,
  previous?: Finding,
) {
  const finding = { ...problem, contract: contract.id, rule: digest(contract.text) };
  if (verdict && !verdict.stands) {
    memory.add({ ...finding, state: "disproved", confirmed: false, note: verdict.why });
    return;
  }
  // Keep the original words for matching when the checker corrects the consequence.
  if (verdict?.goesWrong) Object.assign(finding, { proposal: problem.problem, problem: verdict.goesWrong });
  if (verdict?.doneWhen) finding.doneWhen = verdict.doneWhen;
  const open = { ...finding, state: "open" as const, confirmed: !!verdict };
  if (!previous) return memory.add(open);
  // A verified recurrence keeps its number but replaces the old explanation and evidence.
  delete previous.proposal;
  delete previous.evidence;
  delete previous.title;
  reopen(previous);
  Object.assign(previous, open);
}

export function decide(finding: Finding, reason: string, verdict: Verdict) {
  const { stands, checked = false, why, contradiction } = verdict;
  const proof = contradiction ? ` See ${contradiction.path}: ${contradiction.quote.trim()}` : "";
  if (stands) (finding.refused ??= []).push({ reason, why: why + proof });
  else Object.assign(finding, { state: "accepted", reason, checked });
}

function reopen(finding: Finding) {
  finding.state = "open";
  delete finding.note;
}

export function settle(
  here: Finding[],
  settled: NonNullable<Answers["review"]["earlier"]>,
  contract: Contract,
) {
  for (const { number, fixed, quote } of settled) {
    const finding = here.find((one) => one.number === number);
    if (finding?.state === "fixed" && !fixed) reopen(finding);
    if (finding?.state !== "open") continue;
    if (!fixed) {
      if (quote) finding.quote = quote;
      continue;
    }
    finding.state = "fixed";
    if (finding.rule !== digest(contract.text))
      finding.note = "it is fixed under the new wording of its contract";
  }
}

/** Two reports about the same place, even if one quotes a little more of it. */
export function isSame(a: Quote, b: Quote): boolean {
  return a.path === b.path && (contains(a.quote, b.quote) || contains(b.quote, a.quote));
}

const squash = (text: string) => text.replaceAll(/\s+/g, " ").trim();
/** Whether a quote is in a text, however either of them is spaced. */
export const contains = (text: string, quote: string) =>
  squash(quote) !== "" && squash(text).includes(squash(quote));

/**
 * Moves findings along with their code, and closes those that no question can settle any more, because their file or their
 * contract left the change.
 */
export function followChange(findings: Finding[], { contracts, snapshot, selected }: ReviewPlan) {
  const { changes } = snapshot;
  for (const finding of findings) {
    // Git knows no old path for a file that is new in the change, so there the quote has to tell.
    const change =
      changes.find(({ path }) => path === finding.path) ??
      changes.find(({ from }) => from === finding.path) ??
      (!snapshot.paths.has(finding.path) &&
        changes.find(({ path }) => contains(snapshot.changedLines(path) ?? "", finding.quote)));
    if (change) finding.path = change.path;
    if (finding.state !== "open" || !selected(finding.path)) continue;
    const contract = contracts.find(({ id }) => id === finding.contract);
    if (contract && change) continue;
    finding.state = "fixed";
    if (!contract) finding.note = "its contract was removed";
    else finding.note = "its file is no longer in the change";
  }
}
