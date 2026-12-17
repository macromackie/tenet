import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap }: Walkthrough) {
  return `<p>Each contract and adopted rule gets one row. Tenet compares staged, unstaged and untracked source with HEAD.</p>
    ${sample(failure.command, failure.output)}
    <p>The helper fails early. Missing dependency declarations leave another row open.</p>
    ${block(gap)}
    <p>A <a href="/ask">confirmed finding</a> returns 1 even with gaps. Gaps alone return 2.</p>
    <h2>Recheck</h2>
    <p><a href="/quickstart">Moving the helper</a> resolves both issues.</p>
    ${sample(fix.command, fix.output)}
    <p>Repeat without editing.</p>
    ${sample(replay.command, replay.output)}
    <p>Unaffected rows fall outside the change. Unchanged rows reuse verified passes. Exact replay preserves failures too.</p>
    <h2>Comparisons</h2>
    <p>Compare a PR against its merge base.</p>
    ${block(command(examples.pullRequest))}
    <p>Audit the repository or bypass prior verdicts, probe receipts and analysis summaries for this change.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Maintenance</h2>
    <p>Compare 20 or 100 commits in <code>maintenance.testTrends</code>. Check history gaps before reading a warning’s <code>drilldown</code> by suite. Separate edits from renames and role transfers.</p>
    <p>Audits rank <a href="/architecture">campaigns</a>. Two judges explain the cited subject and its consumer, test or implementation. Disputes and unsupported votes leave a range. No provider means no score. Scores never change exits. See <code>maintenance.trendAvailability.reason</code> for missing comparisons.</p>
    <h2>Reports</h2>
    <p><code>elapsedMs</code> includes discovery through proof staging. Rows can overlap. Replayed, unchanged and unaffected rows record zero.</p>
    <p>JSON preserves gaps and receipts. Inspect <code>diagnostics.prePublication</code> for parses and cache hits. Compare <code>spend.actualUsd</code> with <code>reservedUsd</code>. Uncertain reservations count toward the budget.</p>
    <p>Use <code>--github</code> for annotations and a summary.</p>`;
}
