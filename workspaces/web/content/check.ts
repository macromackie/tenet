import { block, sample } from "../src/render.ts";
import { command, edits, examples, type Walkthrough } from "../src/walkthrough/index.ts";

export function check({ scenes: [, fail, , preview, pass] }: Walkthrough) {
  return `<p>Check the change and <a href="/ask">ask about a finding</a> using its reference.</p>
    ${sample(fail.command, fail.output)}
    <h2>Preview the correction</h2>
    ${sample(preview.command, preview.output)}
    <p>Move the helper beside the provider, update the import and recheck.</p>
    ${sample(pass.command, pass.output)}
    <h2>Check size without compilers</h2>
    ${block(command(examples.size))}
    <p>Repeat <code>--clause</code> or separate IDs with commas. Only selected clauses count. To preview a new file, save this array as <code>../edits.json</code>.</p>
    ${block(edits)}
    ${block(command(examples.file))}
    <p>Use <code>--overlay -</code> for stdin. A null text deletes the path in the snapshot. Generated files remain compiler inputs but skip oxfmt.</p>
    <h2>Read the report</h2>
    <p>In <code>tenet.check/2</code>, <code>native</code> lists targets and counts planned, launched, reused and failed checks. For incomplete runs, read <code>completeness_reason</code> and shared <code>causes</code>. Empty workspace globs appear in <code>advisories</code>.</p>
    <p>Use <code>--include-excluded</code> to expand exclusions. With <code>--head-only</code> the missing comparison stays unverified. Progress goes to stderr. Invalid requests return <code>tenet.error/1</code> and exit 3.</p>`;
}
