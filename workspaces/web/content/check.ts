import { block, sample } from "../src/render.ts";
import { command, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: { failure, fix, replay }, gap }: Walkthrough) {
  return `<p>By default, Tenet compares staged, unstaged and untracked source with HEAD. Each contract and each adopted rule gets one checklist row.</p>
    ${sample(failure.command, failure.output)}
    <p>The helper failure appears before the checklist settles. A separate row stays inconclusive because the two source directories have no declared dependency table.</p>
    ${block(gap)}
    <p>The confirmed finding takes precedence and the check exits with 1. A gap alone returns 2. <a href="/ask">Inspect the finding</a> before editing.</p>
    <h2>Recheck your edit</h2>
    <p>Moving the helper next to the provider resolves both issues in the <a href="/quickstart">example</a>. The Git comparison still covers the entire change.</p>
    ${sample(fix.command, fix.output)}
    <p>Repeat the check without editing.</p>
    ${sample(replay.command, replay.output)}
    <p>An unaffected row was outside the impact of the change. An unchanged row is a prior pass whose evidence still holds. An exact replay preserves failures too.</p>
    <h2>Choose the comparison</h2>
    <p>For a pull request, compare with the merge base of your branch and the target ref.</p>
    ${block(command(examples.pullRequest))}
    <p>A clean working tree has no changes to review. Audit the whole repository with the first command below. The second forces a new evaluation of the change.</p>
    ${block([command(examples.audit), command(examples.fresh)].join("\n"))}
    <h2>Read the report</h2>
    <p>Use <code>--json</code> for one document on stdout. Check <code>scope</code>, <code>baseSha</code> and <code>stale</code> before acting on findings. Compare <code>rows</code> with <code>claims</code> and read <code>gaps</code> even after a failure.</p>
    <p>Use <code>--github</code> for escaped annotations and an Actions summary. Tenet never posts a comment.</p>`;
}
