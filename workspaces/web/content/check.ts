import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap }: Walkthrough) {
  return `<p>One row per contract or rule compares staged, unstaged and untracked changes with HEAD.</p>
    ${sample(failure.command, failure.output)}
    <p>The helper fails. Missing dependencies leave a row open.</p>
    ${block(gap)}
    <p>A <a href="/ask">confirmed finding</a> returns 1 even with gaps. Gaps alone return 2.</p>
    <h2>Recheck</h2>
    <p><a href="/quickstart">Moving the helper</a> resolves both issues.</p>
    ${sample(fix.command, fix.output)}
    <p>Repeat without editing.</p>
    ${sample(replay.command, replay.output)}
    <p>Unaffected rows are out of scope. Unchanged rows reuse passes. Replay preserves failures.</p>
    <h2>Comparisons</h2>
    <p>Compare a PR with its merge base. An equivalent match is nonblocking <code>existing</code> debt. New findings and unknown comparisons block the change.</p>
    ${block(command(examples.pullRequest))}
    <p>Audit all files or recheck without cached evidence.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Maintenance</h2>
    <p>Compare 20 or 100 commits in <code>maintenance.testTrends</code>. Check history gaps, renames and role transfers in each suite’s <code>drilldown</code>.</p>
    <p>Audits rank <a href="/architecture">campaigns</a>. Disputed votes leave a range. Scores require a provider and never change exits. See <code>maintenance.trendAvailability.reason</code> for missing comparisons.</p>
    <h2>Reports</h2>
    <p><code>elapsedMs</code> includes discovery through proof staging. Rows can overlap. Replayed, unchanged and unaffected rows record zero.</p>
    <p>JSON retains gaps and receipts. See <code>diagnostics.prePublication</code> for parses and cache hits. Compare <code>spend.actualUsd</code> with <code>reservedUsd</code>. Uncertain spend counts.</p>
    <p><code>--github</code> annotates added lines and summarizes off-diff findings and debt.</p>`;
}
