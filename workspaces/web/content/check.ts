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
    <p>Check <code>testTrends</code> in status or <code>maintenance.testTrends</code> in audits. Compare test and production growth over this edit and up to 20 and 100 commits. Check for shallow history. If tests keep growing faster with few removals, look for overlap. When consolidating, show which assertion still catches lost work after a restart.</p>
    <p>Whole-tree audits rank <a href="/architecture">architectural campaigns</a>. Only audits run the maintainability rubric. With model access, two judges independently score each sample 1 (met) or 0 (missed). Missing or disputed judgments leave a range. For example, six met, one missed and one disputed gives 75–87.5%. Without a provider the rubric stays unassessed. Scores never affect checklist rows or exits.</p>
    <h2>Reports</h2>
    <p>Check <code>scope</code>, <code>baseSha</code>, <code>stale</code> and <code>gaps</code> in <code>--json</code>. Use <code>--github</code> for annotations and an Actions summary.</p>`;
}
