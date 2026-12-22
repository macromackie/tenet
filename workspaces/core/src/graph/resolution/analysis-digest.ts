import { version as parserVersion } from "oxc-parser/package.json";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Bun expands this macro before bundling so a standalone check needs no source checkout.
export function analysisSources() {
  const root = resolve(import.meta.dir, "../../../../..");
  const code = new Bun.Glob("workspaces/core/src/{snapshot,graph,contracts,tools,check}/**/*.ts");
  const inputs = [
    ...code.scanSync({ cwd: root }),
    "bun.lock",
    "mise.toml",
    "tsconfig.json",
    "package.json",
    "workspaces/core/package.json",
    "workspaces/core/build.ts",
  ];
  const hash = new Bun.CryptoHasher("sha256");
  for (const path of inputs.sort()) {
    hash.update(path + "\0");
    hash.update(Bun.SHA256.hash(readFileSync(resolve(root, path))));
  }
  return { digest: hash.digest("hex"), parserVersion };
}
