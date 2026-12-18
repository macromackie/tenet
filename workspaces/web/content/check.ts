import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap }: Walkthrough) {
  return `<p>One row per rule compares changes with HEAD. <code>check</code> requires <code>OPENROUTER_API_KEY</code> and positive limits (exit 3 otherwise); agents invoke probes as tools.</p>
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
    <p>Compare a PR with its base. Matched debt is nonblocking <code>existing</code>; new findings and unknown comparisons block.</p>
    ${block(command(examples.pullRequest))}
    <p>Audit all files or recheck without cached evidence.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Maintenance</h2>
    <p>Compare 20 or 100 commits in <code>maintenance.testTrends</code>. Check history gaps, renames and role transfers in each suite’s <code>drilldown</code>.</p>
    <p>Audits rank <a href="/architecture">campaigns</a>. Independent judges score criteria without changing exits. See <code>maintenance.trendAvailability.reason</code> for missing trends.</p>
    <h2>Reports</h2>
    <p><code>elapsedMs</code> spans discovery to staging; replayed, unchanged and unaffected rows record zero.</p>
    <p>JSON keeps gaps, receipts, <code>diagnostics.prePublication</code>, and <code>spend.actualUsd</code> vs <code>reservedUsd</code>.</p>
    <p><code>--github</code> annotates added lines and summarizes off-diff findings and debt.</p>`;
}
