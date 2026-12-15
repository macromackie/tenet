import { openProject } from "../contracts/index.ts";
import { standards } from "../packs/index.ts";

export function workingTree(root: string) {
  return openProject(
    { root, base: null, headOnly: true, allowLegacy: true, overlay: [], cache: null },
    standards,
  );
}
