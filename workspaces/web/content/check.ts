import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap, summary, reply }: Walkthrough) {
  return `<p>Tenet compares staged, unstaged and untracked files with HEAD. Each contract or adopted rule gets one row. Review requires <a href="/reference#limits">OpenRouter access</a>.</p>
<h2>Read the result</h2>
${sample(failure.command, failure.output)}
<p>The helper has no owner. A separate check needs a dependency map.</p>
${block(gap)}
<p>The final report starts with the verdict and counts, followed by the comparison, elapsed time, token usage, probe cache hits and spend.</p>
${block(summary)}
<p>Exit 1 means a violation blocks the change, even with gaps. Gaps alone give exit 2 (inconclusive). A complete, clean check passes with exit 0.</p>
<p>In JSON, a finding’s <code>status</code> is <code>new</code> for a regression, <code>existing</code> for inherited debt or <code>unknown</code> if the baseline is uncertain. Check <code>blocking</code> separately. A confirmed violation can still block with an unknown baseline. Tenet keeps unrelated gaps separate.</p>
<p>Tenet groups TS2307 imports when it can identify a missing dependency or generated file. Install or generate it and recheck. Use <code>--json</code> for every location.</p>
<h2>Recheck</h2>
<p><a href="/quickstart">Move the helper</a> and check again.</p>
${sample(fix.command, fix.output)}
<p>Repeat without edits.</p>
${sample(replay.command, replay.output)}
<p>Unaffected rows fall outside the change. Unchanged rows reuse verified passes. Replaying a complete run preserves failures too.</p>
<p>You can also reply to a finding or gap after an edit.</p>
${block(reply)}
<p>Tenet checks your lead against the evidence. Reversing a behavioral finding on unchanged code requires new evidence and independent confirmation. Replies inherit the original scope and base. Omit <code>--base</code>, <code>--all</code> and <code>--fresh</code>. Use <a href="/ask">ask</a> for questions.</p>
<h2>Choose a scope</h2>
<p>Check a PR locally against the merge base. Keep PR CI credential-free.</p>
${block(command(examples.pullRequest))}
<p>Audit all files including inherited debt, or force a fresh review of the change.</p>
${block([command(examples.audit), command(examples.fresh)].join("\n"))}
<p>Audits report test growth in <code>maintenance.testTrends</code>. Use <code>maintenance.trend</code> to compare scores or <code>maintenance.trendAvailability.reason</code> to see why a comparison is missing. Scores never change the exit code.</p>`;
}
