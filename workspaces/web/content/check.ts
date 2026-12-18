import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap }: Walkthrough) {
  return `<p>One coordinator splits review of changes since HEAD among fast parallel workers (one row per rule); both can run tools like TypeScript. Set <code>OPENROUTER_API_KEY</code> and positive limits (defaults apply when unset).</p>
    ${sample(failure.command, failure.output)}
    <p>The helper fails one rule. Tenet cannot verify another without a dependency map.</p>
    ${block(gap)}
    <p>Exit 0 means pass, 1 means <a href="/ask">confirmed fail</a> (even with missing evidence), and 2 means inconclusive.</p>
    <h2>Recheck</h2>
    <p><a href="/quickstart">Move the helper</a> and recheck.</p>
    ${sample(fix.command, fix.output)}
    <p>Repeat without editing.</p>
    ${sample(replay.command, replay.output)}
    <p>Unaffected rules do not apply. Unchanged rules reuse earlier passes. Repeating an identical check keeps any failures.</p>
    <h2>Comparisons</h2>
    <p>New violations and incomparable changes fail the check. Matched debt is marked <code>existing</code>.</p>
    ${block(command(examples.pullRequest))}
    <p>Audit the whole repository or rerun without cached results.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Maintenance</h2>
    <p>Audits rank <a href="/architecture">suggested improvements</a>. One worker scores each sampled item from saved evidence; scores never affect exits.</p>
    <p>Inspect 20 or 100 commits in <code>maintenance.testTrends</code> (including renames and files moved between tests and production). Missing trends explain why in <code>maintenance.trendAvailability.reason</code>.</p>
    <h2>Reports</h2>
    <p>JSON includes missing evidence, tool results, <code>elapsedMs</code>, <code>diagnostics.prePublication</code> and measured vs reserved cost.</p>
    <p><code>--github</code> annotates added lines and summarizes other findings and existing debt.</p>`;
}
