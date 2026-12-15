import { block } from "../src/render.ts";

export function architecture() {
  return `<p>One check freezes its inputs. Every finding points back to the snapshot and policy that produced it.</p>
    ${block(`Files + Git + virtual edits
            |
         Snapshot
            |
    Graph + contracts
            |
       Obligations
         /     \\
  Mechanical   Review
         \\     /
      Sealed report
            |
    Formats + follow-up`)}
    <p>Local syntax gives a function’s size even when a generated import is missing. The graph reports that missing input separately. Test imports still have to respect public entry points, but they cannot create production cycles.</p>
    <h2>What changes after a move?</h2>
    <p>Moving the retry helper changes directory membership and the provider’s import. Tenet revalidates dependent queries. When a result keeps its fingerprint, unrelated work can stay valid. An earlier search that found nothing also matters.</p>
    <p>Checks write local history under <code>.tenet/</code>. Experiments run in isolation. Only explicit adoption updates configuration. You own every production edit.</p>
    <p>See the <a href="/quickstart">mail provider example</a>.</p>`;
}
