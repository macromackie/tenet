import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap }: Walkthrough) {
  return `<p>The coordinator reviews changes since HEAD, one row per rule. It can delegate to workers. Both can run probes. Set <code>OPENROUTER_API_KEY</code> and positive limits to avoid exit 3.</p>
    ${sample(failure.command, failure.output)}
    <p>The helper fails one rule. Another lacks evidence.</p>
    ${block(gap)}
    <p>A <a href="/ask">confirmed violation</a> returns 1 even with gaps. Gaps alone return 2.</p>
    <h2>Recheck</h2>
    <p><a href="/quickstart">Move the helper</a> and recheck.</p>
    ${sample(fix.command, fix.output)}
    <p>Repeat without editing.</p>
    ${sample(replay.command, replay.output)}
    <p>Unaffected rows are out of scope. Unchanged rows reuse passes. Replay preserves failures.</p>
    <h2>Comparisons</h2>
    <p>New findings and unknown comparisons block a PR. Matched debt is <code>existing</code>.</p>
    ${block(command(examples.pullRequest))}
    <p>Audit all files or bypass cached evidence.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Maintenance</h2>
    <p>Audits rank <a href="/architecture">campaigns</a>. One worker judges each sampled criterion from frozen evidence. Scores never affect exits.</p>
    <p>Inspect 20 or 100 commits in <code>maintenance.testTrends</code>. Each suite’s <code>drilldown</code> tracks renames and role transfers. For missing trends see <code>maintenance.trendAvailability.reason</code>.</p>
    <h2>Reports</h2>
    <p>JSON includes gaps, receipts, <code>elapsedMs</code>, <code>diagnostics.prePublication</code> and actual vs reserved spend.</p>
    <p><code>--github</code> annotates added lines and summarizes other findings and debt.</p>`;
}
