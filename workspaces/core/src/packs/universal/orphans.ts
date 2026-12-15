import { reshapeClause } from "../../contracts/index.ts";
import { Effect } from "effect";
import { type Inspection, source, under } from "../inspection.ts";

function directory(path: string, root: string | null) {
  if (!source.test(path)) return;
  const relative =
    root !== null && path.startsWith(root)
      ? path.slice(root.length)
      : path.split(/(?:^|\/)src\//u).at(-1);
  if (!relative) return;
  const match = /(?:^|\/)(?:utils|common|shared|types)\//u.exec(relative);
  if (match) return path.slice(0, path.length - relative.length + match.index + match[0].length);
  return undefined;
}

export const orphans = Effect.fn("tenet.packs.orphans")(function* (check: Inspection) {
  const { policy, read, snapshot } = check.ctx;
  const root = policy.topology && under(policy.topology.root, "");
  const seen = new Set<string>();
  for (const path of yield* read.get(snapshot.glob, "**/*")) {
    const dir = directory(path, root);
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    check.fail(
      check.item.clause === reshapeClause("orphan") ? dir : path,
      "Unowned directory " + dir,
      "Shared helpers obscure which module owns the behavior.",
    );
  }
});
