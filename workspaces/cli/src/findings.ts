import type { Contract } from "./contracts.ts";
import type { Finding, Memory, Problem } from "./memory.ts";
import type { Answers } from "./reviewer.ts";
import { assignMove, type ReviewPlan } from "./plan.ts";
import { digest } from "./question.ts";
import type { Verdict } from "./review.ts";

export const issueOf = (finding: Finding) => finding.issue ?? finding.number;

/** Disproving a revision or finding a different problem leaves the original to settle. */
export function unresolvedOriginal(previous: Finding | undefined, verdict: Verdict) {
  return previous?.state === "open" && (verdict.different || !verdict.stands) ? previous : undefined;
}

export function record(
  memory: Memory,
  contract: Contract,
  problem: Problem,
  verdict: Verdict,
  previous?: Finding,
) {
  const original = unresolvedOriginal(previous, verdict);
  let unanswered: number | undefined;
  if (original) {
    if (verdict.resolved?.trim()) {
      original.note = verdict.resolved;
      close(original, verdict.resolved);
    } else unanswered = issueOf(original);
  } else if (previous?.state === "accepted" && verdict.different) {
    unanswered = issueOf(previous);
  }
  const finding = { ...problem, contract: contract.id, rule: digest(contract.text) };
  if (!verdict.stands) {
    if (previous?.state === "accepted" && !verdict.different) {
      previous.path = problem.path;
      previous.quote = problem.quote;
    }
    memory.add({ ...finding, state: "disproved", note: verdict.why });
    return { finding: undefined, unanswered };
  }
  const open = {
    ...finding,
    problem: verdict.goesWrong!,
    doneWhen: verdict.doneWhen!,
    state: "open" as const,
  };
  if (!previous || verdict.different) return { finding: memory.add(open), unanswered };
  // Keep the number and reply history, even if this time there is no title or supporting quote.
  delete previous.evidence;
  delete previous.title;
  forgetException(previous);
  delete previous.note;
  delete previous.resolution;
  return { finding: Object.assign(previous, open), unanswered };
}

function forgetException(finding: Finding) {
  delete finding.reason;
  delete finding.checked;
}

function close(finding: Finding, why: string) {
  finding.resolution = finding.reason ? `Former exception: ${finding.reason}\nClosed because: ${why}` : why;
  finding.state = "fixed";
  forgetException(finding);
}

export function decide(finding: Finding, reason: string, verdict: Verdict) {
  const { stands, checked = false, why, contradiction } = verdict;
  const proof = contradiction ? ` See ${contradiction.path}: ${contradiction.quote.trim()}` : "";
  if (stands) (finding.refused ??= []).push({ reason, why: why + proof });
  else Object.assign(finding, { state: "accepted", reason, checked });
}

export function settle(
  here: Finding[],
  settled: NonNullable<Answers["review"]["earlier"]>,
  contract: Contract,
) {
  for (const { number, decision, why } of settled) {
    if (decision !== "fixed") continue;
    const finding = here.find((one) => one.number === number)!;
    close(finding, why);
    if (finding.rule !== digest(contract.text))
      finding.note = "it is fixed under the new wording of its contract";
  }
}

const squash = (text: string) => text.replaceAll(/\s+/g, " ").trim();
/** Whether a quote is in a text, however either of them is spaced. */
export const contains = (text: string, quote: string) =>
  squash(quote) !== "" && squash(text).includes(squash(quote));

/**
 * Moves findings along with their code, and closes those that no question can settle any more, because their file or their
 * contract left the change.
 */
export function followChange(findings: Finding[], { contracts, snapshot, selected, reviews }: ReviewPlan) {
  const { changes } = snapshot;
  const ambiguous: { finding: Finding; outside: boolean }[] = [];
  for (const finding of findings) {
    const active = finding.state === "open" || finding.state === "accepted";
    const contract = contracts.find(({ id }) => id === finding.contract);
    const change =
      changes.find(({ path }) => path === finding.path) ?? changes.find(({ from }) => from === finding.path);
    // Git cannot track a rename of a newly added file. A copied quote needs a reviewer to identify the operation.
    if (!change && contract && !snapshot.paths.has(finding.path)) {
      // After a second rename Git reports the base name, even for a quoted line that never changed.
      const matches = changes.filter(
        ({ path }) =>
          contains(snapshot.changedLines(path) ?? "", finding.quote) ||
          contains(snapshot.read(path) ?? "", finding.quote),
      );
      if (matches.length && (selected(finding.path) || matches.some((file) => selected(file.path)))) {
        const outside = matches.some(({ path }) => !selected(path));
        if (!outside && assignMove(reviews.get(contract) ?? [], matches, finding)) continue;
        if (active) ambiguous.push({ finding, outside });
        continue;
      }
    }
    if (change) finding.path = change.path;
    if (!active || !selected(finding.path)) continue;
    if (contract && change) continue;
    finding.note = contract ? "its file is no longer in the change" : "its contract was removed";
    close(finding, finding.note);
  }
  return ambiguous;
}
