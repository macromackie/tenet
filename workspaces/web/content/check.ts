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
    <p>Repeat <code>--clause</code> or use commas. Preview a new file with this array in <code>../edits.json</code>.</p>
    ${block(edits)}
    ${block(command(examples.file))}
    <p>Use <code>--overlay -</code> for stdin. A null text deletes the path in the snapshot.</p>
    <h2>Generated inputs</h2>
    <p>In <code>tenet.toml</code>, name the ignored source exactly.</p>
    ${block('[roles]\ngenerated = ["apps/web/src/routeTree.gen.ts"]')}
    <p>Generate it before checking. Imports and tsc see it on disk without an overlay. Oxfmt and oxlint skip it.</p>
    <h2>Read the report</h2>
    <p>In <code>tenet.check/2</code>, <code>native</code> lists targets and counts planned, launched, reused and failed checks. For incomplete runs, read <code>completeness_reason</code> and shared <code>causes</code>. Empty workspace globs appear in <code>advisories</code>.</p>
    <p>Use <code>--include-excluded</code> to expand exclusions. With <code>--head-only</code> the missing comparison stays unverified. Progress goes to stderr. Invalid requests return <code>tenet.error/1</code> and exit 3.</p>`;
}
