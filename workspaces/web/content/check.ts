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
    <p>Audit the repository or force a fresh change check.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Maintenance</h2>
    <p>Compare <code>testTrends</code> in status or <code>maintenance.testTrends</code> in audits over the edit and 20 or 100 commits. Renames retain edits. Net lines equal <code>added - deleted + transfersIn - transfersOut</code>. Check history gaps before interpreting growth.</p>
    <p>Audits rank <a href="/architecture">campaigns</a>. Two judges score each sample 1 or 0. Disputes leave a range. Without a provider the rubric stays unassessed. Scores never change exits. See <code>maintenance.trendAvailability.reason</code> for missing comparisons.</p>
    <h2>Reports</h2>
    <p><code>elapsedMs</code> includes discovery through proof staging. Rows can overlap. Replayed, unchanged and unaffected rows record zero.</p>
    <p>Text counts affected claims. JSON preserves each probe gap and receipt.</p>
    <p>Use <code>--json</code> for scope, base and freshness or <code>--github</code> for annotations and a summary.</p>`;
}
